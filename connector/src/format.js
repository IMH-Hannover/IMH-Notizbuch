// Datenformat des IMH Notizbuchs (Spiegel von index.html, Abschnitte „Codierung“, „Mindmap“, „Text-Layout“).
// Ändert sich das Format in der App, hier mitziehen; test/test.js und tests/run_connector.js prüfen beides zusammen.
"use strict";

const PW = 1000, A4H = 1414, U = PW / 210;          // Seitenbreite in Einheiten, A4 hoch, Einheiten je mm
const INK = "#1b1f24";
const MM_SYM = [null, "✓", "!", "?", "★"];
const TPL_NAMEN = { blank: "Leere Seite", lines: "Liniert", lines_n: "Liniert (schmal)", lines_w: "Liniert (breit)", grid: "Kariert", grid_n: "Kariert (schmal)", grid_w: "Kariert (groß)",
  dots: "Punktraster", dots_n: "Punktraster (schmal)", imh: "IMH-Block (kariert)", imh_l: "IMH-Block (liniert)", imh_b: "IMH-Block (blanko)", fin: "IMH-Finance-Block (kariert)",
  fin_l: "IMH-Finance-Block (liniert)", fin_b: "IMH-Finance-Block (blanko)", mindmap: "Mindmap" };

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
const norm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");
const isHex = (c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);

/* ---------- Items lesen (nur was der Connector braucht) ---------- */
function decodeItem(s) {
  if (typeof s !== "string" || !s) return null;
  try {
    const k = s[0];
    if (k === "T") { const o = JSON.parse(s.slice(1)); return { t: 2, x: +o.x || 0, y: +o.y || 0, w: +o.w || 300, z: +o.z || 22, txt: String(o.txt || ""), hw: !!o.hw, box: o.box ? { d: o.box === 2 } : null, task: o.task && typeof o.task.id === "string" ? { id: o.task.id, l: String(o.task.l || ""), due: o.task.due || "", done: !!o.task.done } : null }; }
    if (k === "N") { const o = JSON.parse(s.slice(1)); return typeof o.id === "string" ? { t: 4, id: o.id, pa: typeof o.pa === "string" ? o.pa : "", o: +o.o || 0, u: +o.u || 0, sd: o.sd, l: o.l, s: o.s | 0, n: typeof o.n === "string" ? o.n : "", tx: typeof o.tx === "string" ? o.tx : "", r: typeof o.r === "string" ? o.r : "", pd: o.pd && +o.pd.id > 0 ? { id: +o.pd.id, t: String(o.pd.t || "") } : null, crm: o.crm && typeof o.crm.id === "string" ? { id: o.crm.id, t: String(o.crm.t || "") } : null, hwN: Array.isArray(o.k) ? o.k.length : 0, task: o.task || null, f: !!o.f, bd: !!o.bd, sm: typeof o.sm === "string" ? o.sm : "" } : null; }
    if (k === "L") { const o = JSON.parse(s.slice(1)); return { t: 5, a: o.a, b: o.b, tx: typeof o.tx === "string" ? o.tx : "" }; }
    if (k === "M") return { t: 3 };
    if (k === "q" || k === "k" || k === "p" || k === "h" || k === "P" || k === "H" || /^[0-9]/.test(k)) return { t: k === "k" || k === "h" || k === "H" ? 1 : 0, ymax: strichUnten(s) };
  } catch { /* defekt: überspringen */ }
  return null;
}
/* unterste y-Koordinate eines Strichs im Format v3 (q…/k…), sonst grob 0 */
function strichUnten(s) {
  if (s[0] !== "q" && s[0] !== "k") return 0;
  const off = s[0] === "k" ? 7 : 9, n = [];
  for (let i = off; i < s.length;) { let res = 0, shift = 0, b; do { b = s.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < s.length); n.push(res & 1 ? ~(res >>> 1) : res >>> 1); }
  let y = 0, m = 0; for (let i = 2; i + 1 < n.length; i += 3) { y += n[i]; m = Math.max(m, y / 20); }
  return m + n[0] / 20;
}

/* ---------- Items schreiben ---------- */
const r1 = (v) => Math.round(v * 10) / 10;
function textItem({ x, y, w, z = 22, txt, fett = false, c = INK, task = null }) {
  return "T" + JSON.stringify({ x: r1(x), y: r1(y), w: Math.round(w), z: r1(z), c, txt, ...(fett && txt ? { fm: [[0, txt.length, 1, 0]] } : {}),
    ...(task ? { task: { id: task.id, l: task.l, ...(task.due ? { due: task.due } : {}) } } : {}) });
}
function knotenItem(n) {
  const o = { id: n.id, pa: n.pa || "", o: Math.round((n.o || 0) * 1e4) / 1e4, u: n.u || Date.now() };
  if (n.sd) o.sd = n.sd; if (n.l) o.l = n.l; if (n.s) o.s = n.s; if (n.n) o.n = n.n; if (n.tx) o.tx = n.tx;
  return "N" + JSON.stringify(o);
}

/* ---------- Text auf liniertem Papier (Vorlage „Liniert (schmal)“: Linien alle 6 mm ab 18 mm) ---------- */
const TEXT = { tpl: "lines_n", z: 22, x: 20 * U, w: PW - 40 * U, L: 6 * U, top: 18 * U, unten: 8 * U, grund: 1.1 };
// Zeilen schätzen (eher zu viele: die App bricht mit echter Schriftbreite um und braucht höchstens so viele)
function zeilen(txt, w = TEXT.w, z = TEXT.z) {
  const max = Math.max(8, Math.floor(w / (z * 0.6))), out = [], umbruch = new Set();
  for (const para of String(txt).split("\n")) {
    let line = "";
    for (const wort of para.split(/\s+/).filter(Boolean)) {
      let wt = wort;
      while (wt.length > max) { if (line) { out.push(line); line = ""; } out.push(wt.slice(0, max)); wt = wt.slice(max); }
      if (!line) line = wt; else if ((line + " " + wt).length <= max) line += " " + wt; else { out.push(line); line = wt; }
    }
    out.push(line); umbruch.add(out.length - 1);
  }
  out.umbruch = umbruch; // Index der Zeilen, nach denen im Original ein Zeilenumbruch steht
  return out;
}
const zusammen = (z, von, bis) => { let s = ""; for (let i = von; i < bis; i++) s += z[i] + (i < bis - 1 ? (z.umbruch.has(i) ? "\n" : " ") : ""); return s; };
const linieY = (i) => TEXT.top + i * TEXT.L;                 // Linie i (0 = oberste)
const zeilenAnzahl = (h) => Math.floor((h - TEXT.unten - TEXT.top) / TEXT.L) + 1;
// Oberkante des Textblocks, dessen erste Grundlinie auf Linie i liegt
const blockY = (i) => linieY(i) - TEXT.z * TEXT.grund;

/* Markdown-artigen Text in Absätze zerlegen: Leerzeile trennt, „# “ = Überschrift (fett), „- “/„* “ = Aufzählung */
function absaetze(text) {
  const out = []; let cur = [];
  const fertig = () => { if (cur.length) out.push({ txt: cur.join("\n"), fett: false }); cur = []; };
  for (const roh of String(text || "").replace(/\r/g, "").split("\n")) {
    const z = roh.replace(/\s+$/, "");
    if (!z.trim()) { fertig(); continue; }
    const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(z);
    if (h) { fertig(); out.push({ txt: h[1].replace(/\*\*/g, ""), fett: true }); continue; }
    const li = /^(\s*)[-*•]\s+(.*)$/.exec(z), nr = /^(\s*)(\d+[.)])\s+(.*)$/.exec(z);
    const ein = (s) => "   ".repeat(Math.min(3, Math.floor(s.length / 2)));
    cur.push((li ? ein(li[1]) + "• " + li[2] : nr ? ein(nr[1]) + nr[2] + " " + nr[3] : z).replace(/\*\*(.+?)\*\*/g, "$1"));
  }
  fertig();
  return out;
}

/* Unterkante des Inhalts einer Seite (Einheiten) */
function inhaltUnten(items) {
  let m = 0;
  for (const s of items || []) {
    const it = decodeItem(s); if (!it) continue;
    if (it.t === 2) m = Math.max(m, it.y + zeilen(it.txt, it.w, it.z).length * it.z * 1.3);
    else if (it.t <= 1) m = Math.max(m, it.ymax || 0);
    else if (it.t === 3) { try { const p = JSON.parse(s.slice(1)).p; for (let i = 1; i < p.length; i += 2) m = Math.max(m, +p[i] || 0); } catch {} }
  }
  return m;
}
const leereSeite = (tpl = TEXT.tpl) => ({ id: uid(), h: A4H, bg: null, ...(tpl !== "grid" ? { tpl } : {}), items: [] });
const textSeiteOk = (p) => p && !p.bg && p.tpl !== "mindmap" && !String(p.tpl || "").startsWith("f_") && (p.h || A4H) >= 600;

/* Text an Seiten anhängen: auf der letzten passenden Seite unter dem Inhalt, sonst auf neuen Seiten.
   Gibt die neuen bzw. ergänzten Seiten zurück (pages wird verändert). */
function textAnhaengen(pages, text, { aufgaben = [] } = {}) {
  const bloecke = absaetze(text).map((b) => ({ ...b, task: null }));
  for (const a of aufgaben) bloecke.push({ txt: a.label, fett: false, task: a.task });
  if (!bloecke.length) return [];
  const geaendert = new Set();
  let pg = pages[pages.length - 1], zeile;
  if (textSeiteOk(pg)) {
    const unten = inhaltUnten(pg.items);
    zeile = unten <= 0 ? 1 : Math.max(1, Math.ceil((unten - TEXT.top) / TEXT.L) + 2); // eine Linie Abstand
  }
  const neueSeite = () => { pg = leereSeite(); pages.push(pg); zeile = 1; };
  if (!textSeiteOk(pg) || zeile >= zeilenAnzahl(pg.h || A4H) - 1) neueSeite();
  for (let bi = 0; bi < bloecke.length; bi++) {
    const b = bloecke[bi], x = b.task ? TEXT.x + TEXT.z * 1.6 : TEXT.x, w = b.task ? TEXT.w - TEXT.z * 1.6 : TEXT.w;
    const z = zeilen(b.txt, w); let i = 0;
    if (b.fett && bi > 0 && zeile > 1) zeile++;            // Leerzeile vor Überschriften
    while (i < z.length) {
      let frei = zeilenAnzahl(pg.h || A4H) - zeile;
      if (frei < Math.min(2, z.length - i)) { neueSeite(); frei = zeilenAnzahl(pg.h) - zeile; }
      const bis = Math.min(z.length, i + frei);
      const txt = i === 0 && bis === z.length ? b.txt : zusammen(z, i, bis);
      pg.items.push(textItem({ x, y: blockY(zeile), w, txt, fett: b.fett, task: b.task }));
      geaendert.add(pg.id);
      zeile += bis - i; i = bis;
    }
    if (!b.task && !(b.fett && bloecke[bi + 1])) zeile++;   // Absatzabstand (nicht nach Überschrift, nicht zwischen Aufgaben)
  }
  return pages.filter((p) => geaendert.has(p.id));
}

/* ---------- Mindmap aus Gliederung ---------- */
// gliederung: { text, symbol?, notiz?, kinder?: [...] } → Mindmap-Seite mit Wurzel "r"+Seiten-ID
const SYMBOLE = { "✓": 1, "✔": 1, ok: 1, erledigt: 1, "!": 2, wichtig: 2, "?": 3, frage: 3, "★": 4, "*": 4, stern: 4 };
function mindmapSeite(gliederung, { layout = "r" } = {}) {
  const pg = { id: uid(), h: A4H, bg: null, tpl: "mindmap", items: [] }, t0 = Date.now();
  const rid = "r" + pg.id;
  const sym = (s) => s == null || s === "" ? 0 : SYMBOLE[String(s).trim().toLowerCase()] || 0;
  const zaehle = (g) => 1 + (g.kinder || []).reduce((a, k) => a + zaehle(k), 0);
  let n = 0;
  pg.items.push(knotenItem({ id: rid, pa: "", o: 0, u: t0, l: ["r", "t", "f"].includes(layout) ? layout : "r", tx: String(gliederung.text || "").slice(0, 300), s: sym(gliederung.symbol), n: gliederung.notiz ? String(gliederung.notiz).slice(0, 4000) : "" }));
  const seiten = { 1: 0, "-1": 0 };
  const add = (g, pa, ebene, o) => {
    const id = uid() + (++n).toString(36);
    let sd = 0;
    if (ebene === 1) { const last = zaehle(g); sd = seiten[1] <= seiten[-1] ? 1 : -1; seiten[sd] += last; }
    pg.items.push(knotenItem({ id, pa, o, u: t0, ...(sd ? { sd } : {}), tx: String(g.text || "").slice(0, 300), s: sym(g.symbol), n: g.notiz ? String(g.notiz).slice(0, 4000) : "" }));
    (g.kinder || []).forEach((k, i) => add(k, id, ebene + 1, i + 1));
    return id;
  };
  (gliederung.kinder || []).forEach((k, i) => add(k, rid, 1, i + 1));
  return { seite: pg, knoten: n + 1 };
}

/* Gliederung als Text (eingerückte Liste, wie mindmapText sie ausgibt) → Baum.
   Erste Zeile ohne Spiegelstrich = zentrales Thema (sonst titel). Am Zeilenende optional ein Symbol (✓ ! ? ★),
   Notiz zum Knoten nach „ — Notiz: “ oder „ :: “. */
function gliederungAusText(text, titel) {
  const knoten = (roh) => {
    let t = String(roh).trim(), notiz = "";
    const m = /\s+(?:—|--|-)\s*Notiz:\s*|\s+::\s+/i.exec(t);
    if (m) { notiz = t.slice(m.index + m[0].length).trim(); t = t.slice(0, m.index).trim(); }
    let symbol = "";
    const sm = /\s+(\[?[✓✔!?★]\]?)$/.exec(t);
    if (sm) { symbol = sm[1].replace(/[[\]]/g, ""); t = t.slice(0, sm.index).trim(); }
    return { text: t.replace(/\*\*/g, ""), symbol, notiz, kinder: [] };
  };
  const zeilen = String(text || "").replace(/\r/g, "").replace(/\t/g, "  ").split("\n").filter((l) => l.trim());
  let root = null; const stapel = [];
  for (const l of zeilen) {
    const m = /^(\s*)(?:[-*•+]|\d+[.)])\s+(.*)$/.exec(l);
    if (!m && !root && !stapel.length) { root = knoten(l.replace(/^#+\s*/, "")); continue; }
    if (!root) root = { text: String(titel || "Mindmap"), symbol: "", notiz: "", kinder: [] };
    const einzug = m ? m[1].length : 0, k = knoten(m ? m[2] : l);
    while (stapel.length && stapel[stapel.length - 1].e >= einzug) stapel.pop();
    (stapel.length ? stapel[stapel.length - 1].k.kinder : root.kinder).push(k);
    stapel.push({ e: einzug, k });
  }
  return root || { text: String(titel || "Mindmap"), symbol: "", notiz: "", kinder: [] };
}

/* Mindmap-Seite als Gliederung (Text) */
function mindmapText(page) {
  const nodes = new Map();
  for (const s of page.items || []) { const it = decodeItem(s); if (it && it.t === 4) { const o = nodes.get(it.id); if (!o || it.u > o.u) nodes.set(it.id, it); } }
  const rid = "r" + page.id, root = nodes.get(rid) || [...nodes.values()].find((x) => !x.pa);
  if (!root) return "(leere Mindmap)";
  const kids = new Map();
  for (const x of nodes.values()) { if (x === root) continue; const pa = nodes.has(x.pa) && x.pa !== x.id ? x.pa : root.id; if (!kids.has(pa)) kids.set(pa, []); kids.get(pa).push(x); }
  const zeile = (x) => (x.tx || x.r || (x.hwN ? "(handschriftlich)" : "(leer)")) + (x.s ? " " + MM_SYM[x.s] : "") + (x.task ? (x.task.done ? " [Aufgabe erledigt]" : " [Aufgabe]") : "") + (x.pd ? " [Pipedrive-Deal " + x.pd.id + (x.pd.t ? " „" + x.pd.t + "“" : "") + "]" : "") + (x.crm ? " [CRM-Deal" + (x.crm.t ? " „" + x.crm.t + "“" : "") + "]" : "") + (x.bd ? " [Rahmen]" : "") + (x.n ? " — Notiz: " + x.n.replace(/\s+/g, " ") : "") + (x.sm ? " — Fazit: " + x.sm : "");
  const out = [], seen = new Set();
  const walk = (x, d) => { if (seen.has(x.id)) return; seen.add(x.id); out.push("  ".repeat(d) + (d ? "- " : "") + zeile(x)); for (const k of (kids.get(x.id) || []).sort((a, b) => a.o - b.o || (a.id < b.id ? -1 : 1))) walk(k, d + 1); };
  walk(root, 0);
  const name = (id) => { const x = nodes.get(id); return x ? x.tx || x.r || "(handschriftlich)" : "?"; };
  const links = (page.items || []).map((s) => (typeof s === "string" && s[0] === "L" ? decodeItem(s) : null)).filter((l) => l && nodes.has(l.a) && nodes.has(l.b));
  if (links.length) out.push("", "Querverbindungen:", ...links.map((l) => "- " + name(l.a) + " → " + name(l.b) + (l.tx ? " (" + l.tx + ")" : "")));
  return out.join("\n");
}

/* Gliederung aus einer Gesprächszusammenfassung (au[].tr.sum); gleiche Regeln wie der Knopf in der App */
function gliederungAusZusammenfassung(sum, datum) {
  const s = sum || {}, k = (text, extra) => ({ text: String(text || "").slice(0, 300), ...extra });
  const zweige = [];
  if (s.punkte?.length) zweige.push(k("Kernpunkte", { kinder: s.punkte.map((x) => k(x)) }));
  if (s.todos?.length) zweige.push(k("To-dos", { symbol: "!", kinder: s.todos.map((t) => k(t.was + (t.wer ? " – " + t.wer : "") + (t.bis ? " (bis " + t.bis + ")" : ""))) }));
  if (s.entscheidungen?.length) zweige.push(k("Entscheidungen", { symbol: "✓", kinder: s.entscheidungen.map((x) => k(x)) }));
  if (s.offen?.length) zweige.push(k("Offene Fragen", { symbol: "?", kinder: s.offen.map((x) => k(x)) }));
  return { text: (s.titel || "Gespräch") + (datum ? " (" + datum + ")" : ""), notiz: s.kurz || "", kinder: zweige };
}

/* ---------- Suchtext wie fullText() in der App (ohne Handschrift-Erkennung) ---------- */
function suchtext(r) {
  const out = [r.title || ""];
  for (const p of r.pages || []) for (const x of p.items || []) {
    if (typeof x !== "string") continue;
    if (x[0] === "T") { try { const t = JSON.parse(x.slice(1)).txt; if (t) out.push(t); } catch {} }
    else if (x[0] === "N") { try { const o = JSON.parse(x.slice(1)); out.push(o.tx || "", o.r || "", o.n || "", o.sm || ""); } catch {} }
  }
  for (const d of r.pd || []) out.push(d.title, d.org || "");
  for (const d of r.crm || []) if (!d.aus) out.push(d.t);
  for (const a of r.au || []) if (a.tr) { const m = a.tr.sum || {}; out.push(m.titel || "", m.kurz || "", ...(m.punkte || []), ...(m.todos || []).map((t) => t.was || ""), ...(m.entscheidungen || []), ...(m.offen || [])); }
  for (const a of r.au || []) if (a.tr) out.push((a.tr.segs || []).map((g) => g[2]).join(" "));
  return out.filter(Boolean).join(" • ").replace(/\s+/g, " ");
}

module.exports = { PW, A4H, U, TEXT, TPL_NAMEN, MM_SYM, uid, hashStr, norm, decodeItem, textItem, knotenItem, zeilen, absaetze, inhaltUnten, textAnhaengen, leereSeite, mindmapSeite, mindmapText, gliederungAusText, gliederungAusZusammenfassung, suchtext, blockY, linieY };
