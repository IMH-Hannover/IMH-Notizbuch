// Connector-Test ohne Netz: OAuth-Ablauf, alle Werkzeuge über MCP, nachgebautes Google Drive (tests/drivemock.js),
// Google-Token-Endpunkt und IMH Chat. Aufruf: node connector/test/test.js
"use strict";
const crypto = require("crypto");
process.env.CONNECTOR_GOOGLE_CLIENT_ID = "20846939388-test.apps.googleusercontent.com";
process.env.CONNECTOR_GOOGLE_CLIENT_SECRET = "geheim";
process.env.CONNECTOR_SCHLUESSEL = crypto.randomBytes(32).toString("base64");
const M = require("../../tests/drivemock");
const Au = require("../src/auth");
const F = require("../src/format");
const { erstelleApp } = require("../src/server");

let fehler = 0;
const ok = (name, cond, extra = "") => { if (!cond) fehler++; console.log((cond ? "OK   " : "FEHL ") + name + (extra && !cond ? " – " + extra : "")); };

/* Drive-Nachbau aus den Playwright-Tests als fetch */
async function driveFetch(url, opts = {}) {
  const body = opts.body == null ? null : Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(String(opts.body));
  let out;
  const route = {
    request: () => ({ url: () => String(url), method: () => opts.method || "GET", headers: () => Object.fromEntries(Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v])),
      postData: () => body && body.toString("utf8"), postDataBuffer: () => body }),
    fulfill: (r) => { out = r; }
  };
  await M.handle(route);
  return new Response(out.body, { status: out.status || 200, headers: { "Content-Type": out.contentType || "application/json" } });
}
const chatAufrufe = [];
async function apiFetch(url, opts) {
  if (String(url).startsWith("https://imh-chat.web.app/notizbuch")) {
    const b = JSON.parse(opts.body); chatAufrufe.push({ auth: opts.headers.Authorization, ...b });
    if (b.aktion === "chats") return new Response(JSON.stringify({ chats: [{ id: "c1", name: "Team Bau", art: "gruppe" }, { id: "c2", name: "Buchhaltung", art: "gruppe" }], personen: [{ name: "Vlad Test", email: "vlad@imh-hannover.de" }, { name: "Jan", email: "jan@imh-hannover.de", ich: true }] }), { status: 200 });
    if (b.aktion === "senden") return new Response(JSON.stringify({ ok: true, chat: b.chat === "c1" ? "Team Bau" : "Vlad Test", chatId: b.chat || "d9" }), { status: 200 });
    return new Response(JSON.stringify({ id: "A" + chatAufrufe.length, zustaendig: b.zustaendig || "Jan (ich)" }), { status: 200 });
  }
  return driveFetch(url, opts);
}
const jwt = (p) => "x." + Buffer.from(JSON.stringify(p)).toString("base64url") + ".y";
let googleEmail = "jan@imh-hannover.de", refreshs = 0;
async function googleFetch(url, opts) {
  const p = new URLSearchParams(String(opts.body));
  if (p.get("grant_type") === "authorization_code") return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600, refresh_token: "g-refresh", scope: "openid email https://www.googleapis.com/auth/drive",
    id_token: jwt({ iss: "https://accounts.google.com", aud: process.env.CONNECTOR_GOOGLE_CLIENT_ID, exp: Date.now() / 1000 + 600, email: googleEmail, email_verified: true, name: "Jan" }) }), { status: 200 });
  if (p.get("grant_type") === "refresh_token") { refreshs++; return new Response(JSON.stringify(p.get("refresh_token") === "g-refresh" ? { access_token: "tok", expires_in: 3600 } : { error: "invalid_grant" }), { status: p.get("refresh_token") === "g-refresh" ? 200 : 400 }); }
  return new Response("{}", { status: 400 });
}

/* Ausgangslage in Drive, wie die App sie anlegt */
function vorbereiten() {
  const root = M.mk({ name: "IMH Notizbuch", mimeType: "application/vnd.google-apps.folder", parents: ["root"] });
  const prev = M.mk({ name: "Vorschau", mimeType: "application/vnd.google-apps.folder", parents: [root.id] });
  const lib = { folders: [{ id: "fK", name: "Kunden", parent: "", color: 2 }, { id: "fM", name: "Müller", parent: "fK", color: 2 }], notes: [{ id: "n1aaaaaaaaaaaa", titel: "Besprechung Müller", ordner: "Kunden / Müller", seiten: 3 }] };
  M.mk({ name: "_bibliothek.json", parents: [root.id], mimeType: "application/json" }, Buffer.from(JSON.stringify(lib)));
  const p1 = { id: "p1", h: 1414, bg: null, tpl: "lines", items: [F.textItem({ x: 95, y: 100, w: 800, txt: "Termin mit Herrn Müller wegen Dachsanierung" }), "q00" + "1b1f24" + "?A?A?A", F.textItem({ x: 95, y: 300, w: 400, txt: "Angebot schicken", task: { id: "T9", l: "chat" } })] };
  const mm = F.mindmapSeite(F.gliederungAusText("Dach\n- Kosten !\n  - Angebot einholen\n- Zeitplan")).seite;
  const p3 = { id: "p3", h: 1414, bg: "img123", items: [] };
  const rec = { v: 3, id: "n1aaaaaaaaaaaa", title: "Besprechung Müller", folder: "fM", created: Date.now() - 864e5, updated: Date.now() - 3600e3, pinned: false, pd: [{ id: 7, title: "Dach Müller", org: "Müller GmbH" }],
    au: [{ id: "a1", t0: Date.now() - 864e5, dur: 600, tr: { segs: [[0, "Jan", "Hallo zusammen, es geht um das Dach."]], sum: { titel: "Dachgespräch", kurz: "Dach wird saniert.", punkte: ["Ziegel kaputt"], todos: [{ was: "Gerüst bestellen", wer: "Jan", bis: "Freitag" }], entscheidungen: ["Sanierung 2027"], offen: ["Förderung?"] } } }],
    pages: [p1, mm, p3] };
  const nf = M.mk({ name: "notiz_n1aaaaaaaaaaaa.json", parents: [root.id], mimeType: "application/json", appProperties: { noteId: rec.id }, description: rec.title }, Buffer.from(JSON.stringify(rec)));
  M.mk({ name: "_suche.json", parents: [root.id], mimeType: "application/json" }, Buffer.from(JSON.stringify({ v: 1, notes: { [rec.id]: { v: "1", u: rec.updated, t: F.suchtext(rec) + " • Wasserschaden im Keller", hw: { p1: "Wasserschaden im Keller" } } } })));
  M.mk({ name: "Besprechung – Seite 1 [n1].jpg", parents: [prev.id], mimeType: "image/jpeg", appProperties: { noteId: rec.id, pageId: "p1", h: "x" } }, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  // geteiltes Notizbuch
  const sp = M.mk({ name: "IMH Notizbuch – Team Bau", mimeType: "application/vnd.google-apps.folder", parents: ["root"], appProperties: { imhSpace: "1", spaceName: "Team Bau" } });
  const r2 = { v: 3, id: "n2bbbbbbbbbbbb", title: "Baustelle Lindener Str", folder: "S" + sp.id, created: Date.now(), updated: Date.now(), pages: [{ id: "q1", h: 1414, bg: null, items: [F.textItem({ x: 95, y: 100, w: 800, txt: "Gerüst steht ab Montag" })] }] };
  M.mk({ name: "notiz_n2bbbbbbbbbbbb.json", parents: [sp.id], mimeType: "application/json", appProperties: { noteId: r2.id }, description: r2.title }, Buffer.from(JSON.stringify(r2)));
  return { root, sp, nf };
}

(async () => {
  const D = vorbereiten();
  const lager = Au.speicherLager();
  const app = erstelleApp({ lager, fetchFn: googleFetch, apiFetch });
  const srv = app.listen(0); await new Promise((r) => srv.once("listening", r));
  const B = "http://127.0.0.1:" + srv.address().port;
  const host = { Host: "127.0.0.1:" + srv.address().port };

  // ---- OAuth
  const meta = await (await fetch(B + "/.well-known/oauth-authorization-server")).json();
  ok("Metadaten", meta.token_endpoint.endsWith("/oauth/token") && meta.code_challenge_methods_supported.includes("S256"));
  const ohne = await fetch(B + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  ok("/mcp ohne Token → 401 mit resource_metadata", ohne.status === 401 && /resource_metadata=/.test(ohne.headers.get("www-authenticate")));
  const reg = await (await fetch(B + "/oauth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", client_name: "Claude" }) })).json();
  ok("Client registriert", !!reg.client_id && !reg.client_secret);
  const schlecht = await fetch(B + "/oauth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://boese.example/cb"] }) });
  ok("Fremde Rückruf-Adresse abgelehnt", schlecht.status === 400);
  const verifier = crypto.randomBytes(40).toString("base64url"), challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const anmelden = async () => {
    const a = await fetch(B + "/oauth/authorize?" + new URLSearchParams({ client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback", response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "s1" }), { redirect: "manual" });
    const g = new URL(a.headers.get("location"));
    const cb = await fetch(B + "/oauth/google-callback?" + new URLSearchParams({ state: g.searchParams.get("state"), code: "gcode" }), { redirect: "manual" });
    return { g, cb };
  };
  googleEmail = "fremd@gmail.com";
  const fremd = await anmelden();
  ok("Fremdes Google-Konto abgelehnt", fremd.cb.status === 403);
  googleEmail = "jan@imh-hannover.de";
  const { g, cb } = await anmelden();
  ok("Weiter zu Google mit Drive-Bereich", g.searchParams.get("scope").includes("auth/drive") && g.searchParams.get("access_type") === "offline");
  const back = new URL(cb.headers.get("location"));
  ok("Rückkehr zu Claude mit Code", back.origin === "https://claude.ai" && back.searchParams.get("state") === "s1" && !!back.searchParams.get("code"));
  const tok = await (await fetch(B + "/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code"), code_verifier: verifier, client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback" }) })).json();
  ok("Token erhalten", !!tok.access_token && !!tok.refresh_token);
  const gespeichert = await lager.hol(Au.K.nutzer, "jan@imh-hannover.de");
  ok("Google-Refresh-Token nur verschlüsselt gespeichert", gespeichert.google && !JSON.stringify(gespeichert).includes("g-refresh"));
  const tok2 = await (await fetch(B + "/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tok.refresh_token, client_id: reg.client_id }) })).json();
  ok("Refresh-Token erneuert", !!tok2.access_token);

  // ---- MCP
  let rpcId = 0;
  const rpc = async (method, params) => {
    const r = await fetch(B + "/mcp", { method: "POST", headers: { Authorization: "Bearer " + tok2.access_token, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) });
    const j = await r.json(); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result;
  };
  const tool = async (name, args) => { const r = await rpc("tools/call", { name, arguments: args }); const t = r.content.find((c) => c.type === "text")?.text || ""; return { r, t, j: (() => { try { return JSON.parse(t); } catch { return null; } })(), err: !!r.isError }; };
  await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  const liste = await rpc("tools/list", {});
  ok("10 Werkzeuge", liste.tools.length === 10, liste.tools.map((t) => t.name).join(","));

  let x = await tool("notizen_auflisten", {});
  ok("Auflisten: beide Notizbücher und Ordner", x.j?.anzahl === 2 && x.j.notizbuecher.includes("Team Bau") && x.j.ordner["Persönlich"].includes("Kunden / Müller"), x.t);
  x = await tool("notizen_suchen", { suche: "wasserschaden" });
  ok("Suche findet erkannte Handschrift (Index der App)", x.j?.treffer[0]?.id === "n1aaaaaaaaaaaa" && /Wasserschaden/.test(x.j.treffer[0].auszug), x.t);
  x = await tool("notizen_suchen", { suche: "Gerüst montag" });
  ok("Suche im geteilten Notizbuch (ohne Index, direkt gelesen)", x.j?.treffer[0]?.notizbuch === "Team Bau", x.t);
  x = await tool("notizen_suchen", { suche: "Förderung" });
  ok("Suche in Gesprächszusammenfassung", x.j?.treffer[0]?.id === "n1aaaaaaaaaaaa", x.t);

  x = await tool("notiz_lesen", { notiz: "Besprechung Müller", mit_abschrift: true });
  ok("Lesen: Text, Aufgabe, Mindmap-Gliederung, Handschrift, Zusammenfassung",
    /Ordner: Kunden \/ Müller/.test(x.t) && /☐ Angebot schicken/.test(x.t) && /  - Kosten !\n    - Angebot einholen/.test(x.t) && /Wasserschaden im Keller/.test(x.t) && /Gerüst bestellen – Jan/.test(x.t) && /Hallo zusammen/.test(x.t) && /PDF-Seite/.test(x.t), x.t);
  x = await tool("notiz_lesen", { notiz: "https://imh-hannover.github.io/IMH-Notizbuch/#n=n1aaaaaaaaaaaa&p=1", seiten: "1", seiten_als_bild: true });
  ok("Lesen per Link mit Seitenbild", x.r.content.some((c) => c.type === "image" && c.mimeType === "image/jpeg") && /veraltet|Stand vor/.test(x.t + JSON.stringify(x.r.content)), JSON.stringify(x.r.content).slice(0, 300));

  // ---- Schreiben
  x = await tool("notiz_anlegen", { titel: "Claude-Test", text: "# Überschrift\nErster Absatz mit **fett**.\n\n- Punkt eins\n- Punkt zwei", ordner: "Müller" });
  ok("Notiz angelegt im Ordner", x.j?.ordner === "Kunden / Müller" && !!x.j.id, x.t);
  const neuId = x.j.id;
  const neuF = [...M.files.values()].find((f) => f.name === "notiz_" + neuId + ".json");
  const neuRec = JSON.parse(neuF.content.toString());
  ok("Datei wie von der App: appProperty, v3, by, liniert", neuF.appProperties.noteId === neuId && neuF.parents[0] === D.root.id && neuRec.v === 3 && neuRec.by === "jan@imh-hannover.de" && neuRec.folder === "fM" && neuRec.pages[0].tpl === "lines_n" && neuRec.pages[0].items.length === 3);
  x = await tool("notiz_anlegen", { titel: "X", text: "y", ordner: "Gibtsnicht" });
  ok("Unbekannter Ordner → Fehler mit Liste", x.err && /Kunden \/ Müller/.test(x.t), x.t);
  x = await tool("notiz_anlegen", { titel: "Im neuen Ordner", text: "Hallo", ordner: "Projekte / 2027", ordner_anlegen: true, notizbuch: "Team Bau" });
  const libSp = JSON.parse([...M.files.values()].find((f) => f.name === "_bibliothek.json" && f.parents[0] === D.sp.id).content.toString());
  ok("Ordner im geteilten Notizbuch angelegt (verschachtelt)", x.j?.ordner === "Projekte / 2027" && libSp.folders.length === 2 && libSp.folders[0].parent === "S" + D.sp.id, x.t);

  x = await tool("mindmap_anlegen", { gliederung: "Urlaubsplanung\n- Ziele ★\n  - Ostsee\n  - Harz ?\n- Budget — Notiz: max. 2000 €\n- Termine\n  - Juli\n  - August", ordner: "Kunden" });
  const mmF = [...M.files.values()].find((f) => f.name === "notiz_" + x.j?.id + ".json"), mmRec = mmF && JSON.parse(mmF.content.toString());
  const knoten = mmRec ? mmRec.pages[0].items.map((s) => JSON.parse(s.slice(1))) : [];
  ok("Mindmap angelegt: Wurzel r+Seite, 8 Knoten, Hauptäste mit sd, Symbole, Notiz", mmRec?.pages[0].tpl === "mindmap" && knoten[0].id === "r" + mmRec.pages[0].id && knoten[0].l === "r" && knoten.length === 8
    && knoten.filter((k) => k.pa === knoten[0].id).every((k) => k.sd === 1 || k.sd === -1) && knoten.some((k) => k.s === 4) && knoten.some((k) => k.s === 3) && knoten.some((k) => k.n === "max. 2000 €"), x.t);

  // Ergänzen mit gleichzeitiger Änderung: zwischen Lesen und Schreiben ändert „die App“ die Datei
  const vorher = JSON.parse(M.files.get(D.nf.id).content.toString());
  // Gleichzeitige Änderung durch „die App“ direkt nach dem Lesen der Notiz (vor der Versionsprüfung)
  const f1 = M.files.get(D.nf.id);
  const fremd2 = JSON.parse(f1.content.toString()); fremd2.pages[0].items.push(F.textItem({ x: 95, y: 600, w: 800, txt: "Von der App gleichzeitig" }));
  const W = require("../src/werkzeuge");
  let zwischen = true;
  const Ws2 = W.sitzung({ email: "jan@imh-hannover.de", token: async () => "tok", fetch: async (u, o) => {
    const r = await apiFetch(u, o);
    if (zwischen && String(u).includes("alt=media") && String(u).includes(D.nf.id)) { zwischen = false; f1.content = Buffer.from(JSON.stringify(fremd2)); f1.version++; }
    return r;
  } });
  const erg = await Ws2.notizErgaenzen({ notiz: "n1aaaaaaaaaaaa", text: "Nachtrag von Claude" });
  const danach = JSON.parse(M.files.get(D.nf.id).content.toString()), alleT = danach.pages.flatMap((p) => p.items).filter((s) => s[0] === "T").map((s) => JSON.parse(s.slice(1)).txt);
  ok("Ergänzen bei gleichzeitiger Änderung: nichts überschrieben", alleT.includes("Von der App gleichzeitig") && alleT.includes("Nachtrag von Claude"), JSON.stringify(alleT));
  ok("Ergänzen: letzte Seite ist PDF → Text auf neuer Seite", erg.text_seiten?.[0] === 4 && danach.pages[3].tpl === "lines_n", JSON.stringify(erg));
  x = await tool("notiz_ergaenzen", { notiz: neuId, text: "Nachtrag unten" });
  const nr = JSON.parse(neuF.content.toString()), ts = nr.pages[0].items.map((s) => JSON.parse(s.slice(1)));
  ok("Ergänzen: Text auf derselben Seite unter dem Inhalt", x.j?.text_seiten?.[0] === 1 && nr.pages.length === 1 && ts[3].txt === "Nachtrag unten" && ts[3].y > ts[2].y + 40, x.t + JSON.stringify(ts.map((t) => t.y)));
  const allesAlt = vorher.pages.flatMap((p) => p.items).every((s) => danach.pages.flatMap((p) => p.items).includes(s));
  ok("Alle vorherigen Items unverändert erhalten", allesAlt && danach.au.length === 1 && danach.pd.length === 1);

  x = await tool("notiz_ergaenzen", { notiz: "n1aaaaaaaaaaaa", gliederung: "Nächste Schritte\n- Gerüst\n- Dachdecker" });
  ok("Ergänzen: Mindmap-Seite angehängt", x.j?.mindmap_seite === 5, x.t);
  x = await tool("mindmap_aus_zusammenfassung", { notiz: "n1aaaaaaaaaaaa" });
  ok("Mindmap aus Zusammenfassung", x.j?.mindmap_seite === 6 && /Dachgespräch/.test(x.j.gliederung) && /To-dos !\n    - Gerüst bestellen – Jan \(bis Freitag\)/.test(x.j.gliederung) && /Offene Fragen \?/.test(x.j.gliederung), x.t);

  x = await tool("aufgaben_aus_notiz", { notiz: "n1aaaaaaaaaaaa", aufgaben: [{ titel: "Gerüst bestellen", frist: "2026-12-11", zustaendig: "Vlad" }, { titel: "Förderung prüfen" }] });
  const letzte = JSON.parse(M.files.get(D.nf.id).content.toString());
  const chips = letzte.pages.flatMap((p) => p.items).filter((s) => s.includes('"task":{"id":"A')).map((s) => JSON.parse(s.slice(1)));
  ok("Aufgaben in IMH Chat angelegt (Google-Token, Link zur Notiz)", x.j?.angelegt.length === 2 && chatAufrufe[0].auth === "Bearer tok" && chatAufrufe[0].aktion === "anlegen" && /#n=n1aaaaaaaaaaaa/.test(chatAufrufe[0].notizen) && chatAufrufe[0].frist === "2026-12-11", x.t);
  ok("Aufgaben-Plaketten in der Notiz", chips.length === 2 && chips[0].task.l === "chat" && chips[0].task.due === "2026-12-11" && /fällig 11\.12\./.test(chips[0].txt), JSON.stringify(chips));

  // ---- Notiz als PDF an IMH Chat
  const pdfOrd = M.mk({ name: "PDF", mimeType: "application/vnd.google-apps.folder", parents: [D.root.id] });
  const kopie = M.mk({ name: "Besprechung Müller.pdf", parents: [pdfOrd.id], mimeType: "application/pdf", appProperties: { imhNote: "n1aaaaaaaaaaaa", u: String(letzte.updated) } }, Buffer.from("%PDF-1.4 test"));
  chatAufrufe.length = 0;
  x = await tool("notiz_an_chat_senden", { notiz: "Besprechung Müller", chat: "team bau", text: "Zur Info" });
  const snd = chatAufrufe.find((c) => c.aktion === "senden");
  ok("Notiz-PDF sofort an Chat gesendet", x.j?.gesendet === true && snd?.chat === "c1" && Buffer.from(snd.base64, "base64").toString() === "%PDF-1.4 test" && snd.name === "Besprechung Müller.pdf" && snd.text === "Zur Info", x.t);
  kopie.appProperties.u = "1"; kopie.modifiedTime = new Date(0).toISOString(); chatAufrufe.length = 0;
  x = await tool("notiz_an_chat_senden", { notiz: "n1aaaaaaaaaaaa", person: "Vlad" });
  const job = [...M.files.values()].find((f) => /^_auftrag_claude_/.test(f.name) && f.content.toString().includes("pdfSenden"));
  const jj = job && JSON.parse(job.content.toString());
  ok("Veraltete Kopie: Auftrag an die App (aktuelles PDF)", x.j?.geplant && !chatAufrufe.some((c) => c.aktion === "senden") && jj?.min === 4 && jj.pdfSenden[0].person === "vlad@imh-hannover.de" && jj.pdfSenden[0].notiz === "n1aaaaaaaaaaaa" && job.parents.includes(D.root.id), x.t);
  x = await tool("notiz_an_chat_senden", { notiz: "n1aaaaaaaaaaaa", person: "Vlad", sofort: true });
  ok("sofort: ältere Kopie geht gleich raus", x.j?.gesendet === true && /geändert/.test(x.j.hinweis), x.t);
  x = await tool("notiz_an_chat_senden", { notiz: "n1aaaaaaaaaaaa", chat: "Gibtsnicht" });
  ok("Unbekannter Chat: klare Meldung", x.err && /nicht gefunden/.test(x.t), x.t);

  // ---- PDF ins Notizbuch
  const anh = M.mk({ name: "Angebot Dach.pdf", parents: ["root"], mimeType: "application/pdf" }, Buffer.from("%PDF-1.4 a"));
  x = await tool("pdf_importieren", { drive: "https://drive.google.com/file/d/" + anh.id + "padding00000000/view", ordner: "Müller" });
  ok("Ungültiger Link abgelehnt", x.err, x.t);
  x = await tool("pdf_importieren", { drive: anh.id + "", ordner: "Müller" });
  const imp = [...M.files.values()].filter((f) => /^_auftrag_claude_/.test(f.name) && f.content.toString().includes("importe")).map((f) => JSON.parse(f.content.toString()));
  ok("PDF aus Drive: Import-Auftrag mit Ordnerpfad", x.j?.geplant && imp[0]?.importe[0].datei === anh.id && imp[0].importe[0].pfad.join("/") === "Kunden/Müller" && imp[0].importe[0].titel === "Angebot Dach", x.t);
  x = await tool("pdf_importieren", { base64: Buffer.from("%PDF-1.4 b").toString("base64"), name: "Scan.pdf", ordner: "Neu / Eingang", ordner_anlegen: true });
  const ein = [...M.files.values()].find((f) => f.name === "Scan.pdf"), eo = ein && M.files.get(ein.parents[0]);
  ok("PDF als base64: in „Eingang“ abgelegt und Auftrag", x.j?.geplant && eo?.name === "Eingang" && /Neu \/ Eingang/.test(x.j.ordner), x.t);
  const bild = M.mk({ name: "Tabelle", parents: ["root"], mimeType: "application/vnd.google-apps.spreadsheet" });
  x = await tool("pdf_importieren", { drive: bild.id });
  ok("Kein PDF/Bild: abgelehnt", x.err && /kein PDF/.test(x.t), x.t);

  srv.close();
  console.log(fehler ? `\n${fehler} Fehler` : "\nAlles OK");
  process.exit(fehler ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
