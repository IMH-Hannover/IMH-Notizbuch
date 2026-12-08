package de.imh.notizbuch;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

/**
 * Hintergrund-Abgleich: Alle ca. 30 Minuten startet Android diesen Dienst, solange die App nicht geoeffnet ist.
 * Er laedt die Web-App in einer unsichtbaren Ansicht (Native.bg() = true), die einmal vollstaendig mit Google Drive abgleicht
 * und sich dann mit Native.bgDone() zurueckmeldet. Beim naechsten Oeffnen der App ist alles schon aktuell.
 * Der Zugang kommt still ueber das Google-Konto des Geraets (kein Fenster). Oeffnet man die App, wird der Lauf sofort beendet.
 */
public class BgSyncService extends JobService {
    private static final int JOB_ID = 9101;
    private static final long PERIOD = 30L * 60 * 1000;
    private static final String APP_URL = "https://imh-hannover.github.io/IMH-Notizbuch/";
    private static final String APP_HOST = "imh-hannover.github.io";
    private static BgSyncService current; // nur im Hauptthread benutzt

    private final Handler h = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> finish(false);
    private WebView web;
    private JobParameters params;
    private boolean done;

    static void schedule(Context c) {
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            JobInfo old = js.getPendingJob(JOB_ID);
            if (old != null && old.getIntervalMillis() == PERIOD) return;
            JobInfo.Builder b = new JobInfo.Builder(JOB_ID, new ComponentName(c, BgSyncService.class))
                .setPeriodic(PERIOD).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setRequiresBatteryNotLow(true).setPersisted(true);
            js.schedule(b.build());
        } catch (Exception ignored) { }
    }

    static void cancel(Context c) {
        try { JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE); if (js != null) js.cancel(JOB_ID); } catch (Exception ignored) { }
    }

    /** Die App wurde geoeffnet: laufenden Hintergrund-Abgleich sofort beenden (Hauptthread). */
    static void abort() { BgSyncService s = current; if (s != null) s.finish(false); }

    @Override
    public boolean onStartJob(JobParameters p) {
        SharedPreferences prefs = getSharedPreferences("auth", MODE_PRIVATE);
        if (prefs.getString("account", "").isEmpty() || current != null) return false; // nicht angemeldet
        if (MainActivity.visible || System.currentTimeMillis() - MainActivity.stoppedAt < 120000) return false; // App offen oder gerade erst verlassen
        current = this; params = p; done = false;
        try {
            web = new WebView(getApplicationContext());
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setDatabaseEnabled(true); s.setAllowFileAccess(false);
            s.setUserAgentString(s.getUserAgentString() + " IMHNotizbuchApp/1");
            web.addJavascriptInterface(new BgBridge(), "IMHNative");
            web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    Uri u = r.getUrl(); return !APP_HOST.equals(u.getHost()); // nichts anderes oeffnen
                }
            });
            web.loadUrl(APP_URL);
            h.postDelayed(timeout, 280000); // hoechstens knapp 5 Minuten
            return true;
        } catch (Exception e) {
            cleanup(); return false;
        }
    }

    @Override
    public boolean onStopJob(JobParameters p) { cleanup(); return false; } // vom System beendet (Akku, Netz): naechster Lauf in 30 Minuten

    private void finish(boolean again) {
        JobParameters p = params;
        boolean was = !done;
        cleanup();
        if (was && p != null) jobFinished(p, again);
    }

    private void cleanup() {
        done = true; params = null; h.removeCallbacks(timeout);
        if (web != null) { try { web.destroy(); } catch (Exception ignored) { } web = null; }
        if (current == this) current = null;
    }

    private void authResult(final String json) {
        h.post(() -> { if (web != null) web.evaluateJavascript("window.__imhAuth&&window.__imhAuth(" + json + ")", null); });
    }

    private void authError(String code) { authResult("{\"error\":\"" + code + "\"}"); }

    /** Frischen Zugang still vom Konto des Geraets holen: den zwischengespeicherten verwerfen, damit er nicht gleich ablaeuft. */
    private void fetchToken() {
        final SharedPreferences p = getSharedPreferences("auth", MODE_PRIVATE);
        final String name = p.getString("account", ""), scope = p.getString("scope", "");
        if (name.isEmpty() || scope.isEmpty()) { authError("signedout"); return; }
        try {
            final AccountManager am = AccountManager.get(this);
            final Account acc = new Account(name, "com.google");
            am.getAuthToken(acc, "oauth2:" + scope, null, false, f1 -> {
                try {
                    String t1 = f1.getResult().getString(AccountManager.KEY_AUTHTOKEN);
                    if (t1 == null) { authError("token"); return; }
                    am.invalidateAuthToken("com.google", t1);
                    am.getAuthToken(acc, "oauth2:" + scope, null, false, f2 -> {
                        try {
                            String t2 = f2.getResult().getString(AccountManager.KEY_AUTHTOKEN);
                            if (t2 == null) { authError("token"); return; }
                            JSONObject o = new JSONObject(); o.put("access_token", t2); o.put("expires_in", 3000);
                            authResult(o.toString());
                        } catch (Exception e) { authError("token"); }
                    }, null);
                } catch (Exception e) { authError("token"); }
            }, null);
        } catch (Exception e) { authError("token"); }
    }

    /** Was die Web-App im Hintergrund von der Huelle abfragen kann (Teilmenge der Bruecke der Hauptansicht, ohne Anzeige- und Dateifunktionen). */
    final class BgBridge {
        @JavascriptInterface public boolean bg() { return true; }
        @JavascriptInterface public int version() { return 10; }
        @JavascriptInterface public boolean penButton() { return false; }
        @JavascriptInterface public String lastTouch() { return ""; }
        @JavascriptInterface public int keyboard() { return 0; }
        @JavascriptInterface public String sharedInfo() { return "[]"; }
        @JavascriptInterface public String sharedRead(int index, double offset, int len) { return ""; }
        @JavascriptInterface public void sharedClear() { }
        @JavascriptInterface public void signIn(String clientId, String scope, String hint, String prompt) { authError("interaction"); }
        @JavascriptInterface public void signIn(String clientId, String scope, String hint, String prompt, String hd) { authError("interaction"); }
        @JavascriptInterface public void signOut() { }
        @JavascriptInterface public void refresh() { h.post(BgSyncService.this::fetchToken); }
        @JavascriptInterface public boolean fileBegin(String name, String mime) { return false; }
        @JavascriptInterface public boolean fileChunk(String b64) { return false; }
        @JavascriptInterface public boolean fileSendTo(String title, String pkg) { return false; }
        @JavascriptInterface public boolean fileShare(String title) { return false; }
        @JavascriptInterface public void bgDone() { h.post(() -> finish(false)); }
    }
}
