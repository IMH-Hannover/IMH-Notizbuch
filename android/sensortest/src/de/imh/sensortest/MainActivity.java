package de.imh.sensortest;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.TreeSet;

/** Zeigt, was das Tablet einer echten Android-App bei Finger, Handballen und Stifttaste meldet. */
public class MainActivity extends Activity {
    private static final String[][] STEPS = {
        {"Finger", "Lege EINEN Finger in dieses Feld, bewege ihn kurz und nimm ihn wieder weg."},
        {"Handballen", "Lege die Hand so in dieses Feld wie beim Schreiben (Handballen auf dem Display) und nimm sie wieder weg. Ohne Stift."},
        {"Handballen mit Stift", "Lege die Hand wie beim Schreiben auf und schreibe mit dem Stift ein Wort in dieses Feld."},
        {"Taste im Schweben", "Halte den Stift knapp UEBER dieses Feld (nicht aufsetzen) und druecke die Stifttaste zwei Mal kurz."},
        {"Taste halten und ziehen", "Halte die Stifttaste gedrueckt, setze den Stift in diesem Feld auf, ziehe einen Strich und hebe ab. Erst dann die Taste loslassen."},
    };

    private static final class Res {
        float touchMajor, touchMinor, toolMajor, size, pressure;
        int pointers, cancels, flagCanceled, touchEvents;
        final TreeSet<String> tools = new TreeSet<>();
        final LinkedHashSet<String> pen = new LinkedHashSet<>();
        final LinkedHashSet<String> keys = new LinkedHashSet<>();
        float penPressure; int penEvents;
    }

    private final Res[] res = new Res[STEPS.length];
    private int step = 0;
    private String fingerDevice = "", penDevice = "";
    private TextView head, area, out;
    private Button next, share;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        for (int i = 0; i < res.length; i++) res[i] = new Res();
        int pad = dp(16);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(pad, pad, pad, pad);
        root.setBackgroundColor(Color.rgb(23, 22, 20));

        head = new TextView(this);
        head.setTextSize(22); head.setTypeface(Typeface.DEFAULT_BOLD); head.setTextColor(Color.WHITE);
        root.addView(head, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        area = new TextView(this);
        area.setTextSize(18); area.setTextColor(Color.rgb(220, 216, 208)); area.setGravity(Gravity.CENTER);
        area.setPadding(pad, pad, pad, pad); area.setBackgroundColor(Color.rgb(44, 42, 38));
        LinearLayout.LayoutParams ap = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        ap.topMargin = pad; ap.bottomMargin = pad;
        root.addView(area, ap);
        area.setOnTouchListener((v, e) -> { record(e); return true; });
        area.setOnHoverListener((v, e) -> { record(e); return true; });
        area.setOnGenericMotionListener((v, e) -> { record(e); return true; });

        out = new TextView(this);
        out.setTextSize(13); out.setTypeface(Typeface.MONOSPACE); out.setTextColor(Color.WHITE); out.setTextIsSelectable(true);
        ScrollView sc = new ScrollView(this);
        sc.addView(out);
        root.addView(sc, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.END);
        share = new Button(this); share.setText("Ergebnis teilen"); share.setVisibility(View.GONE);
        share.setOnClickListener(v -> {
            Intent i = new Intent(Intent.ACTION_SEND); i.setType("text/plain"); i.putExtra(Intent.EXTRA_TEXT, summary());
            startActivity(Intent.createChooser(i, "Ergebnis teilen"));
        });
        next = new Button(this); next.setText("Weiter");
        next.setOnClickListener(v -> { if (step >= STEPS.length) { finish(); return; } step++; show(); });
        row.addView(share); row.addView(next);
        root.addView(row, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        setContentView(root);
        show();
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private void show() {
        if (step >= STEPS.length) {
            head.setText("Ergebnis - bitte fotografieren oder teilen");
            area.setVisibility(View.GONE); share.setVisibility(View.VISIBLE); next.setText("Schliessen");
            out.setText(summary());
            return;
        }
        head.setText("Test " + (step + 1) + " von " + STEPS.length + ": " + STEPS[step][0]);
        area.setText(STEPS[step][1]);
        Res r = res[step];
        out.setText(r.touchEvents + r.penEvents > 0 ? "Empfangen - \"Weiter\" tippen.\n" + line(step) : "Noch nichts empfangen.");
    }

    private static String tool(int t) {
        switch (t) {
            case 1: return "Finger";
            case 2: return "Stift";
            case 3: return "Maus";
            case 4: return "Radierer";
            case 5: return "Handflaeche";
            default: return "unbekannt(" + t + ")";
        }
    }

    private static String ranges(MotionEvent e) {
        InputDevice d = e.getDevice();
        if (d == null) return "unbekannt";
        StringBuilder sb = new StringBuilder(d.getName());
        int[] axes = {MotionEvent.AXIS_TOUCH_MAJOR, MotionEvent.AXIS_TOUCH_MINOR, MotionEvent.AXIS_TOOL_MAJOR, MotionEvent.AXIS_SIZE, MotionEvent.AXIS_PRESSURE, MotionEvent.AXIS_DISTANCE};
        String[] names = {"TOUCH_MAJOR", "TOUCH_MINOR", "TOOL_MAJOR", "SIZE", "PRESSURE", "DISTANCE"};
        for (int i = 0; i < axes.length; i++) {
            InputDevice.MotionRange m = d.getMotionRange(axes[i], e.getSource());
            sb.append(" | ").append(names[i]).append(m == null ? " -" : String.format(Locale.US, " %.0f..%.0f", m.getMin(), m.getMax()));
        }
        return sb.toString();
    }

    private void record(MotionEvent e) {
        if (step >= STEPS.length) return;
        Res r = res[step];
        boolean pen = false;
        for (int i = 0; i < e.getPointerCount(); i++) { int t = e.getToolType(i); if (t == MotionEvent.TOOL_TYPE_STYLUS || t == MotionEvent.TOOL_TYPE_ERASER) pen = true; }
        if (pen) {
            if (penDevice.isEmpty()) penDevice = ranges(e);
            r.penEvents++;
            r.penPressure = Math.max(r.penPressure, e.getPressure());
            if (r.pen.size() < 16) r.pen.add(MotionEvent.actionToString(e.getActionMasked()).replace("ACTION_", "") + " " + tool(e.getToolType(0)) + " Taste=" + e.getButtonState() + (e.getPressure() > 0 ? " D+" : " D0"));
        } else {
            if (fingerDevice.isEmpty()) fingerDevice = ranges(e);
            r.touchEvents++;
            r.pointers = Math.max(r.pointers, e.getPointerCount());
            if (e.getActionMasked() == MotionEvent.ACTION_CANCEL) r.cancels++;
            if ((e.getFlags() & 0x20) != 0) r.flagCanceled++; // FLAG_CANCELED: vom System als unbeabsichtigt markiert
            for (int i = 0; i < e.getPointerCount(); i++) {
                r.tools.add(tool(e.getToolType(i)));
                r.touchMajor = Math.max(r.touchMajor, e.getTouchMajor(i));
                r.touchMinor = Math.max(r.touchMinor, e.getTouchMinor(i));
                r.toolMajor = Math.max(r.toolMajor, e.getToolMajor(i));
                r.size = Math.max(r.size, e.getSize(i));
                r.pressure = Math.max(r.pressure, e.getPressure(i));
            }
        }
        show();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (step < STEPS.length && e.getKeyCode() != KeyEvent.KEYCODE_BACK && res[step].keys.size() < 8)
            res[step].keys.add(KeyEvent.keyCodeToString(e.getKeyCode()).replace("KEYCODE_", "") + (e.getAction() == KeyEvent.ACTION_DOWN ? " ab" : " auf"));
        return super.dispatchKeyEvent(e);
    }

    private String line(int i) {
        Res r = res[i];
        StringBuilder sb = new StringBuilder((i + 1) + " " + STEPS[i][0] + ":");
        if (r.touchEvents > 0) sb.append(String.format(Locale.US, "\n   Beruehrung: Art %s | Flaeche %.0fx%.0f | Werkzeug %.0f | Groesse %.3f | Druck %.2f | gleichzeitig %d | abgebrochen %d | als unbeabsichtigt markiert %d",
            r.tools, r.touchMajor, r.touchMinor, r.toolMajor, r.size, r.pressure, r.pointers, r.cancels, r.flagCanceled));
        if (r.penEvents > 0) sb.append(String.format(Locale.US, "\n   Stift: %d Ereignisse | Druck max %.2f | %s", r.penEvents, r.penPressure, String.join(" ; ", r.pen)));
        if (!r.keys.isEmpty()) sb.append("\n   Tasten: ").append(String.join(" ; ", r.keys));
        if (r.touchEvents + r.penEvents == 0 && r.keys.isEmpty()) sb.append(" nichts empfangen");
        return sb.toString();
    }

    private String summary() {
        StringBuilder sb = new StringBuilder("IMH Sensortest\n");
        for (int i = 0; i < STEPS.length; i++) sb.append(line(i)).append('\n');
        sb.append("Geraet Beruehrung: ").append(fingerDevice.isEmpty() ? "-" : fingerDevice).append('\n');
        sb.append("Geraet Stift: ").append(penDevice.isEmpty() ? "-" : penDevice).append('\n');
        sb.append(android.os.Build.MANUFACTURER).append(' ').append(android.os.Build.MODEL).append(" | Android ").append(android.os.Build.VERSION.RELEASE);
        return sb.toString();
    }
}
