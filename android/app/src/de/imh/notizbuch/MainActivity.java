package de.imh.notizbuch;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Android-Huelle fuer das IMH Notizbuch: zeigt die Web-App unveraendert an, wertet Beruehrungen aber vorher selbst aus.
 * - Handballen (grosse oder laengliche Auflageflaeche) erreicht die Web-App nicht.
 * - Die Stifttaste wird der Web-App gemeldet (Radieren, solange sie gehalten wird).
 */
public class MainActivity extends Activity {
    private static final String APP_URL = "https://imh-hannover.github.io/IMH-Notizbuch/";
    private static final String APP_HOST = "imh-hannover.github.io";
    private static final int REQ_FILE = 1, REQ_GEO = 2, REQ_MIC = 3;

    private InkWebView web;
    private ValueCallback<Uri[]> fileCallback;
    private GeolocationPermissions.Callback geoCallback; private String geoOrigin;
    private PermissionRequest micRequest;

    /** WebView mit eigener Auswertung von Finger, Handballen und Stift. */
    static final class InkWebView extends WebView {
        // Messung am Geraet (SM-X930): Fingerkuppe ca. 5x5, Handballen 15-19 x 7-9
        static final float PALM_MAJOR = 11f, PALM_LONG_MAJOR = 9f, PALM_RATIO = 1.6f;
        volatile boolean penButton;
        volatile String lastTouch = "";
        private boolean swallow, sentDown;

        InkWebView(Context c) { super(c); }

        private static boolean isPen(MotionEvent e) {
            int t = e.getToolType(0);
            return t == MotionEvent.TOOL_TYPE_STYLUS || t == MotionEvent.TOOL_TYPE_ERASER;
        }

        private boolean isPalm(MotionEvent e) {
            for (int i = 0; i < e.getPointerCount(); i++) {
                if (e.getToolType(i) == 5) return true; // TOOL_TYPE_PALM
                float a = Math.max(e.getTouchMajor(i), e.getTouchMinor(i)), b = Math.min(e.getTouchMajor(i), e.getTouchMinor(i));
                lastTouch = a + "x" + b;
                if (a >= PALM_MAJOR || (a >= PALM_LONG_MAJOR && b > 0 && a / b >= PALM_RATIO)) return true;
            }
            return false;
        }

        private void setButton(MotionEvent e) {
            boolean b = (e.getButtonState() & (MotionEvent.BUTTON_STYLUS_PRIMARY | MotionEvent.BUTTON_SECONDARY)) != 0;
            if (b == penButton) return;
            penButton = b;
            evaluateJavascript("window.__imhPenButton&&window.__imhPenButton(" + b + ")", null);
        }

        /** Stift-Ereignis ohne Tastenzustand: sonst behandelt die Web-Ansicht den Stift mit Taste als Textauswahl und meldet kein Aufsetzen. */
        private static MotionEvent withoutButtons(MotionEvent e) {
            int n = e.getPointerCount();
            MotionEvent.PointerProperties[] pp = new MotionEvent.PointerProperties[n];
            MotionEvent.PointerCoords[] pc = new MotionEvent.PointerCoords[n];
            for (int i = 0; i < n; i++) {
                pp[i] = new MotionEvent.PointerProperties(); e.getPointerProperties(i, pp[i]);
                pc[i] = new MotionEvent.PointerCoords(); e.getPointerCoords(i, pc[i]);
            }
            return MotionEvent.obtain(e.getDownTime(), e.getEventTime(), e.getAction(), n, pp, pc, e.getMetaState(), 0,
                e.getXPrecision(), e.getYPrecision(), e.getDeviceId(), e.getEdgeFlags(), e.getSource(), e.getFlags());
        }

        @Override
        public boolean dispatchTouchEvent(MotionEvent e) {
            if (isPen(e)) {
                setButton(e);
                if (e.getButtonState() == 0) return super.dispatchTouchEvent(e);
                MotionEvent m = withoutButtons(e);
                try { return super.dispatchTouchEvent(m); } finally { m.recycle(); }
            }
            int a = e.getActionMasked();
            if (a == MotionEvent.ACTION_DOWN) { swallow = false; sentDown = false; }
            if (swallow) return true;
            if (isPalm(e)) { // Handballen: Web-App bekommt nichts davon mit; eine schon begonnene Beruehrung wird abgebrochen
                swallow = true;
                if (sentDown) {
                    MotionEvent c = MotionEvent.obtain(e); c.setAction(MotionEvent.ACTION_CANCEL);
                    try { super.dispatchTouchEvent(c); } finally { c.recycle(); }
                }
                return true;
            }
            if (a == MotionEvent.ACTION_DOWN) sentDown = true;
            return super.dispatchTouchEvent(e);
        }

        @Override
        public boolean dispatchGenericMotionEvent(MotionEvent e) {
            if (!isPen(e)) return super.dispatchGenericMotionEvent(e);
            setButton(e);
            int a = e.getActionMasked();
            if (a == MotionEvent.ACTION_BUTTON_PRESS || a == MotionEvent.ACTION_BUTTON_RELEASE) return true;
            if (e.getButtonState() == 0) return super.dispatchGenericMotionEvent(e);
            MotionEvent m = withoutButtons(e);
            try { return super.dispatchGenericMotionEvent(m); } finally { m.recycle(); }
        }
    }

    /** Was die Web-App von der Huelle abfragen kann. */
    final class Bridge {
        @JavascriptInterface public boolean penButton() { return web.penButton; }
        @JavascriptInterface public String lastTouch() { return web.lastTouch; }
        @JavascriptInterface public int version() { return 1; }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int bg = dark ? Color.rgb(23, 22, 20) : Color.rgb(243, 241, 236);
        getWindow().setStatusBarColor(bg); getWindow().setNavigationBarColor(bg);
        if (!dark) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        web = new InkWebView(this);
        web.setBackgroundColor(bg);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false); s.setBuiltInZoomControls(false); s.setTextZoom(100);
        s.setAllowFileAccess(false); s.setGeolocationEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " IMHNotizbuchApp/1");
        web.addJavascriptInterface(new Bridge(), "IMHNative");

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (APP_HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true; // alles andere im Browser oeffnen
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    Intent i = p.createIntent();
                    if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(i, REQ_FILE);
                } catch (Exception ex) { fileCallback = null; cb.onReceiveValue(null); }
                return true;
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) { cb.invoke(origin, true, false); return; }
                geoCallback = cb; geoOrigin = origin;
                requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_GEO);
            }
            @Override public void onPermissionRequest(PermissionRequest r) {
                boolean audio = false;
                for (String x : r.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(x)) audio = true;
                if (!audio || r.getOrigin() == null || !APP_HOST.equals(r.getOrigin().getHost())) { r.deny(); return; }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { r.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE}); return; }
                micRequest = r; requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            }
        });

        setContentView(web);
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(APP_URL);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req != REQ_FILE || fileCallback == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) uris = new Uri[] {data.getData()};
        }
        fileCallback.onReceiveValue(uris); fileCallback = null;
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        boolean ok = false;
        for (int r : res) if (r == PackageManager.PERMISSION_GRANTED) ok = true;
        if (req == REQ_GEO && geoCallback != null) { geoCallback.invoke(geoOrigin, ok, false); geoCallback = null; }
        if (req == REQ_MIC && micRequest != null) { if (ok) micRequest.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE}); else micRequest.deny(); micRequest = null; }
    }

    @Override
    public void onBackPressed() {
        // Zurueck: erst Dialog schliessen bzw. von der Notiz zur Uebersicht, sonst App in den Hintergrund
        web.evaluateJavascript("(function(){var s=document.querySelector('.scrim');if(s){s.remove();return 1}var b=document.querySelector('#t-back');if(b){b.click();return 1}return 0})()",
            v -> { if (!"1".equals(v)) moveTaskToBack(true); });
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
}
