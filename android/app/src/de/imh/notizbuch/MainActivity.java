package de.imh.notizbuch;

import android.Manifest;
import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.content.ClipData;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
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

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.security.SecureRandom;

/**
 * Android-Huelle fuer das IMH Notizbuch: zeigt die Web-App unveraendert an, wertet Beruehrungen aber vorher selbst aus.
 * - Handballen (grosse oder laengliche Auflageflaeche) erreicht die Web-App nicht.
 * - Die Stifttaste wird der Web-App gemeldet (Radieren, solange sie gehalten wird).
 */
public class MainActivity extends Activity {
    private static final String APP_URL = "https://imh-hannover.github.io/IMH-Notizbuch/";
    private static final String APP_HOST = "imh-hannover.github.io";
    private static final int REQ_FILE = 1, REQ_GEO = 2, REQ_MIC = 3, REQ_ACCOUNT = 4;
    static volatile boolean visible; static volatile long stoppedAt; // fuer den Hintergrund-Abgleich (BgSyncService)
    private volatile String lastToken = "";
    private int lastKb = -1;
    private final java.util.ArrayList<File> incoming = new java.util.ArrayList<>();
    private static final String REDIRECT = "de.imh.notizbuch:/oauth2redirect";
    private static final String TOKEN_URL = "https://oauth2.googleapis.com/token";
    private Uri captureUri;
    private FileOutputStream shareOut; private File shareFile; private String shareMime;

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
        /** Hoehe der Bildschirmtastatur in CSS-Pixeln (ab Android 11; sonst verkleinert das System die Ansicht selbst). */
        @JavascriptInterface public int keyboard() { return android.os.Build.VERSION.SDK_INT >= 30 ? Math.round(Math.max(0, lastKb) / getResources().getDisplayMetrics().density) : 0; }
        @JavascriptInterface public int version() { return 10; }

        // ---- Dateien, die aus einer anderen App an das Notizbuch geteilt wurden (z. B. PDFs aus Samsung Notes) ----
        @JavascriptInterface public String sharedInfo() {
            try {
                org.json.JSONArray a = new org.json.JSONArray();
                synchronized (incoming) { for (File f : incoming) { JSONObject o = new JSONObject(); o.put("name", f.getName().replaceFirst("^\\d+-", "")); o.put("size", f.length()); a.put(o); } }
                return a.toString();
            } catch (Exception e) { return "[]"; }
        }
        @JavascriptInterface public String sharedRead(int index, double offset, int len) {
            try {
                File f; synchronized (incoming) { f = incoming.get(index); }
                try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(f, "r")) {
                    r.seek((long) offset); byte[] b = new byte[(int) Math.min(len, r.length() - (long) offset)]; r.readFully(b);
                    return Base64.encodeToString(b, Base64.NO_WRAP);
                }
            } catch (Exception e) { return ""; }
        }
        @JavascriptInterface public void sharedClear() { synchronized (incoming) { for (File f : incoming) f.delete(); incoming.clear(); } }

        // ---- Netzwerkabruf ohne Browser-Sperre (CORS), fuer Plaud. Ergebnis kommt asynchron ueber window.__imhHttp ----
        // Mit Kopfzeilen (Anmeldung) nur an *.plaud.ai; reine Downloads (vorsignierte Links) an jede https-Adresse.
        @JavascriptInterface public void http(final String id, final String method, final String url, final String headers, final String body, final boolean toFile) {
            new Thread(() -> {
                int status = 0; String out = ""; HttpURLConnection c = null;
                try {
                    URL u = new URL(url); String host = u.getHost().toLowerCase();
                    boolean plaud = host.equals("plaud.ai") || host.endsWith(".plaud.ai");
                    if (!"https".equals(u.getProtocol()) || (!plaud && (!toFile || !"GET".equals(method) || (headers != null && headers.length() > 2)))) throw new SecurityException("host");
                    c = (HttpURLConnection) u.openConnection(); c.setRequestMethod(method); c.setConnectTimeout(20000); c.setReadTimeout(120000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36");
                    if (headers != null && headers.length() > 2) { JSONObject h = new JSONObject(headers); java.util.Iterator<String> k = h.keys(); while (k.hasNext()) { String n = k.next(); c.setRequestProperty(n, h.getString(n)); } }
                    if (body != null && !body.isEmpty()) { c.setDoOutput(true); try (OutputStream os = c.getOutputStream()) { os.write(body.getBytes("UTF-8")); } }
                    status = c.getResponseCode();
                    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    if (toFile && status < 400) {
                        File dir = new File(getCacheDir(), "http"); dir.mkdirs(); File f = new File(dir, id.replaceAll("[^A-Za-z0-9_-]", ""));
                        long n = 0; try (OutputStream os = new FileOutputStream(f)) { byte[] b = new byte[65536]; int r; while ((r = in.read(b)) > 0) { os.write(b, 0, r); n += r; } }
                        out = String.valueOf(n);
                    } else if (in != null) {
                        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] b = new byte[16384]; int r; while ((r = in.read(b)) > 0) bo.write(b, 0, r); out = bo.toString("UTF-8");
                    }
                } catch (Exception e) { status = 0; out = String.valueOf(e.getMessage()); }
                finally { if (c != null) c.disconnect(); }
                final String js = "window.__imhHttp&&window.__imhHttp(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(out) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }
        @JavascriptInterface public String httpRead(String id, double offset, int len) {
            try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(new File(new File(getCacheDir(), "http"), id.replaceAll("[^A-Za-z0-9_-]", "")), "r")) {
                r.seek((long) offset); byte[] b = new byte[(int) Math.min(len, r.length() - (long) offset)]; r.readFully(b);
                return Base64.encodeToString(b, Base64.NO_WRAP);
            } catch (Exception e) { return ""; }
        }
        @JavascriptInterface public void httpDone(String id) { new File(new File(getCacheDir(), "http"), id.replaceAll("[^A-Za-z0-9_-]", "")).delete(); }

        // ---- Google-Anmeldung: laeuft im Browser-Fenster des Systems, die App erhaelt nur das Ergebnis ----
        // Anmeldung mit einem Google-Konto, das auf dem Geraet eingerichtet ist: Kontoauswahl von Android, kein Browser-Fenster
        @JavascriptInterface public void signIn(String clientId, String scope, String hint, String prompt) { runOnUiThread(() -> chooseAccount(scope, hint, prompt)); }
        @JavascriptInterface public void signIn(String clientId, String scope, String hint, String prompt, String hd) { runOnUiThread(() -> chooseAccount(scope, hint, prompt)); }
        @JavascriptInterface public void refresh() { runOnUiThread(() -> fetchToken(false)); }
        @JavascriptInterface public void signOut() { runOnUiThread(() -> { invalidate(); prefs().edit().remove("account").remove("refresh").apply(); BgSyncService.cancel(MainActivity.this); }); }

        // ---- Datei aus der Web-App teilen (z. B. PDF): in Stuecken uebergeben, dann Teilen-Dialog ----
        @JavascriptInterface public synchronized boolean fileBegin(String name, String mime) {
            try {
                File dir = new File(getCacheDir(), "share"); dir.mkdirs();
                File[] old = dir.listFiles(); if (old != null) for (File f : old) f.delete();
                shareFile = new File(dir, name.replaceAll("[\\\\/:*?\"<>|]", "-")); shareMime = mime;
                shareOut = new FileOutputStream(shareFile); return true;
            } catch (Exception e) { return false; }
        }
        @JavascriptInterface public synchronized boolean fileChunk(String b64) {
            try { shareOut.write(Base64.decode(b64, Base64.DEFAULT)); return true; } catch (Exception e) { return false; }
        }
        /** Datei direkt an eine bestimmte App geben (z. B. IMH Chat), ohne Auswahlliste. false, wenn die App fehlt. */
        @JavascriptInterface public synchronized boolean fileSendTo(String title, String pkg) {
            try {
                if (shareOut != null) { shareOut.close(); shareOut = null; }
                getPackageManager().getPackageInfo(pkg, 0);
                final Uri uri = ShareProvider.uriFor(shareFile); final String mime = shareMime;
                runOnUiThread(() -> {
                    Intent i = new Intent(Intent.ACTION_SEND); i.setType(mime); i.putExtra(Intent.EXTRA_STREAM, uri);
                    i.putExtra(Intent.EXTRA_SUBJECT, title); i.setClipData(ClipData.newRawUri(title, uri));
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); i.setPackage(pkg);
                    try { startActivity(i); } catch (Exception e) { startActivity(Intent.createChooser(i.setPackage(null), title)); }
                });
                return true;
            } catch (Exception e) { return false; }
        }
        @JavascriptInterface public synchronized boolean fileShare(String title) {
            try {
                if (shareOut != null) { shareOut.close(); shareOut = null; }
                final Uri uri = ShareProvider.uriFor(shareFile); final String mime = shareMime;
                runOnUiThread(() -> {
                    Intent i = new Intent(Intent.ACTION_SEND); i.setType(mime); i.putExtra(Intent.EXTRA_STREAM, uri);
                    i.putExtra(Intent.EXTRA_SUBJECT, title); i.setClipData(ClipData.newRawUri(title, uri));
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(i, title));
                });
                return true;
            } catch (Exception e) { return false; }
        }
    }

    private void invalidate() { try { if (!lastToken.isEmpty()) AccountManager.get(this).invalidateAuthToken("com.google", lastToken); } catch (Exception ignored) { } lastToken = ""; }

    private void chooseAccount(String scope, String hint, String prompt) {
        prefs().edit().putString("scope", scope).apply();
        String known = prefs().getString("account", "");
        if (!known.isEmpty() && known.equalsIgnoreCase(hint) && !"select_account".equals(prompt)) { fetchToken(true); return; }
        try { startActivityForResult(AccountManager.newChooseAccountIntent(null, null, new String[] {"com.google"}, null, null, null, null), REQ_ACCOUNT); }
        catch (Exception e) { authError("accounts"); }
    }

    /** Zugang vom System holen. interactive: Android darf nachfragen (Zustimmung); sonst still im Hintergrund. */
    private void fetchToken(boolean interactive) {
        final String name = prefs().getString("account", ""), scope = prefs().getString("scope", "");
        if (name.isEmpty() || scope.isEmpty()) { authError("signedout"); return; }
        invalidate(); // nie einen abgelaufenen, zwischengespeicherten Zugang zurueckbekommen
        try {
            final AccountManager am = AccountManager.get(this);
            final Account acc = new Account(name, "com.google");
            android.accounts.AccountManagerCallback<Bundle> cb = f -> {
                try {
                    Bundle b = f.getResult();
                    String tok = b.getString(AccountManager.KEY_AUTHTOKEN);
                    if (tok == null) { authError(b.containsKey(AccountManager.KEY_INTENT) ? "interaction" : "token"); return; }
                    lastToken = tok;
                    JSONObject o = new JSONObject(); o.put("access_token", tok); o.put("expires_in", 3000);
                    authResult(o.toString());
                } catch (android.accounts.OperationCanceledException e) { authError("popup_closed"); }
                catch (Exception e) { authError("token"); }
            };
            if (interactive) am.getAuthToken(acc, "oauth2:" + scope, null, this, cb, null);
            else am.getAuthToken(acc, "oauth2:" + scope, null, false, cb, null);
        } catch (Exception e) { authError("token"); }
    }

    private SharedPreferences prefs() { return getSharedPreferences("auth", MODE_PRIVATE); }

    private static String b64url(byte[] b) { return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP); }

    private void authResult(final String json) { runOnUiThread(() -> web.evaluateJavascript("window.__imhAuth&&window.__imhAuth(" + json + ")", null)); }

    private void authError(String code) { authResult("{\"error\":\"" + code + "\"}"); }

    private void startSignIn(String clientId, String scope, String hint, String prompt, String hd) {
        try {
            byte[] r = new byte[32]; new SecureRandom().nextBytes(r);
            String verifier = b64url(r);
            String challenge = b64url(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes("US-ASCII")));
            byte[] st = new byte[12]; new SecureRandom().nextBytes(st); String state = b64url(st);
            prefs().edit().putString("verifier", verifier).putString("state", state).putString("clientId", clientId).apply();
            Uri.Builder u = Uri.parse("https://accounts.google.com/o/oauth2/v2/auth").buildUpon()
                .appendQueryParameter("client_id", clientId).appendQueryParameter("redirect_uri", REDIRECT)
                .appendQueryParameter("response_type", "code").appendQueryParameter("scope", scope)
                .appendQueryParameter("code_challenge", challenge).appendQueryParameter("code_challenge_method", "S256")
                .appendQueryParameter("state", state);
            if (hint != null && !hint.isEmpty()) u.appendQueryParameter("login_hint", hint);
            if (prompt != null && !prompt.isEmpty()) u.appendQueryParameter("prompt", prompt);
            if (hd != null && !hd.isEmpty()) u.appendQueryParameter("hd", hd);
            Intent i = new Intent(Intent.ACTION_VIEW, u.build());
            Bundle b = new Bundle(); b.putBinder("android.support.customtabs.extra.SESSION", null); i.putExtras(b); // als eingebettetes Browser-Fenster (Custom Tab)
            startActivity(i);
        } catch (Exception e) { authError("start"); }
    }

    /** Rueckkehr aus dem Anmeldefenster: Code gegen Zugangsdaten tauschen. */
    private boolean handleAuthIntent(Intent in) {
        Uri d = in == null ? null : in.getData();
        if (d == null || !"de.imh.notizbuch".equals(d.getScheme())) return false;
        final String code = d.getQueryParameter("code"), state = d.getQueryParameter("state"), err = d.getQueryParameter("error");
        final SharedPreferences p = prefs();
        if (err != null || code == null || state == null || !state.equals(p.getString("state", ""))) { authError(err != null ? err : "state"); return true; }
        new Thread(() -> {
            try {
                JSONObject j = post("grant_type=authorization_code&code=" + enc(code) + "&client_id=" + enc(p.getString("clientId", ""))
                    + "&redirect_uri=" + enc(REDIRECT) + "&code_verifier=" + enc(p.getString("verifier", "")));
                if (j.has("refresh_token")) p.edit().putString("refresh", j.getString("refresh_token")).remove("verifier").remove("state").apply();
                deliver(j);
            } catch (Exception e) { authError("network"); }
        }).start();
        return true;
    }

    private void refreshToken() {
        SharedPreferences p = prefs();
        String rt = p.getString("refresh", "");
        if (rt.isEmpty()) { authError("signedout"); return; }
        try {
            JSONObject j = post("grant_type=refresh_token&refresh_token=" + enc(rt) + "&client_id=" + enc(p.getString("clientId", "")));
            if ("invalid_grant".equals(j.optString("error"))) p.edit().remove("refresh").apply(); // Zugriff wurde entzogen: neu anmelden
            deliver(j);
        } catch (Exception e) { authError("network"); }
    }

    private void deliver(JSONObject j) throws Exception {
        if (!j.has("access_token")) { authError(j.optString("error", "token")); return; }
        JSONObject o = new JSONObject(); o.put("access_token", j.getString("access_token")); o.put("expires_in", j.optInt("expires_in", 3600));
        authResult(o.toString());
    }

    private static String enc(String s) throws Exception { return URLEncoder.encode(s, "UTF-8"); }

    private static JSONObject post(String body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(TOKEN_URL).openConnection();
        c.setRequestMethod("POST"); c.setDoOutput(true); c.setConnectTimeout(15000); c.setReadTimeout(15000);
        c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes("UTF-8")); }
        InputStream in = c.getResponseCode() < 400 ? c.getInputStream() : c.getErrorStream();
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return new JSONObject(bo.toString("UTF-8"));
    }

    /** An die App geteilte Dateien in den eigenen Zwischenspeicher uebernehmen und der Web-App melden. */
    private void handleShareIntent(Intent in) {
        if (in == null || !(Intent.ACTION_SEND.equals(in.getAction()) || Intent.ACTION_SEND_MULTIPLE.equals(in.getAction()))) return;
        final java.util.ArrayList<Uri> uris = new java.util.ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(in.getAction())) { java.util.ArrayList<Uri> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) uris.addAll(l); }
        else { Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) uris.add(u); }
        if (uris.isEmpty() && in.getClipData() != null) for (int i = 0; i < in.getClipData().getItemCount(); i++) { Uri u = in.getClipData().getItemAt(i).getUri(); if (u != null) uris.add(u); }
        in.setAction(Intent.ACTION_MAIN); // nicht erneut verarbeiten, wenn die App neu aufgebaut wird
        if (uris.isEmpty()) return;
        new Thread(() -> {
            File dir = new File(getCacheDir(), "incoming"); dir.mkdirs();
            int n = 0;
            for (Uri u : uris) {
                try {
                    String name = null;
                    try (android.database.Cursor c = getContentResolver().query(u, new String[] {android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) { if (c != null && c.moveToFirst()) name = c.getString(0); }
                    if (name == null || name.isEmpty()) name = "Datei";
                    String type = getContentResolver().getType(u);
                    if (!name.contains(".") && type != null) name += "application/pdf".equals(type) ? ".pdf" : type.startsWith("image/") ? "." + type.substring(6).replace("jpeg", "jpg") : type.startsWith("audio/") ? "." + type.substring(6).replace("mpeg", "mp3").replace("x-m4a", "m4a").replace("mp4", "m4a") : "";
                    File f = new File(dir, System.nanoTime() + "-" + name.replaceAll("[\\\\/:*?\"<>|]", "-"));
                    try (InputStream is = getContentResolver().openInputStream(u); FileOutputStream os = new FileOutputStream(f)) { byte[] buf = new byte[65536]; int k; while ((k = is.read(buf)) > 0) os.write(buf, 0, k); }
                    synchronized (incoming) { incoming.add(f); } n++;
                } catch (Exception ignored) { }
            }
            if (n > 0) runOnUiThread(() -> web.evaluateJavascript("window.__imhShared&&window.__imhShared()", null));
        }).start();
    }

    @Override
    protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); handleAuthIntent(intent); handleShareIntent(intent); }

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
                    if (p.isCaptureEnabled()) { // "Foto": Kamera oeffnen, Bild landet im eigenen Zwischenspeicher
                        File dir = new File(getCacheDir(), "share"); dir.mkdirs();
                        captureUri = ShareProvider.uriFor(new File(dir, "foto-" + System.currentTimeMillis() + ".jpg"));
                        Intent c = new Intent(MediaStore.ACTION_IMAGE_CAPTURE); c.putExtra(MediaStore.EXTRA_OUTPUT, captureUri);
                        c.setClipData(ClipData.newRawUri("Foto", captureUri));
                        c.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivityForResult(c, REQ_FILE);
                        return true;
                    }
                    captureUri = null;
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

        // Tastatur: die Web-Ansicht behaelt ihre Groesse (kein Neuaufbau, kein Flackern). Die Hoehe der Tastatur wird der Web-App gemeldet,
        // die Schreibfeld und Formatleiste selbst darueber haelt.
        final android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(bg);
        root.addView(web, new android.widget.FrameLayout.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            final float density = getResources().getDisplayMetrics().density;
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(android.view.WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                final int kb = Math.max(0, ime.bottom - bars.bottom);
                if (kb != lastKb) { lastKb = kb; web.evaluateJavascript("window.__imhKb&&window.__imhKb(" + Math.round(kb / density) + ")", null); }
                return android.view.WindowInsets.CONSUMED;
            });
        }
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(APP_URL);
        handleAuthIntent(getIntent());
        handleShareIntent(getIntent());
        if (!prefs().getString("account", "").isEmpty()) BgSyncService.schedule(this); // Abgleich im Hintergrund alle ~30 Minuten
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req == REQ_ACCOUNT) {
            String name = result == RESULT_OK && data != null ? data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME) : null;
            if (name == null) { authError("popup_closed"); return; }
            prefs().edit().putString("account", name).apply();
            BgSyncService.schedule(this);
            fetchToken(true);
            return;
        }
        if (req != REQ_FILE || fileCallback == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && captureUri != null) uris = new Uri[] {captureUri};
        else if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) uris = new Uri[] {data.getData()};
        }
        fileCallback.onReceiveValue(uris); fileCallback = null; captureUri = null;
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

    @Override protected void onStart() { super.onStart(); visible = true; BgSyncService.abort(); } // der Hintergrund-Abgleich weicht sofort
    @Override protected void onStop() { super.onStop(); visible = false; stoppedAt = System.currentTimeMillis(); }
    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
}
