// Werkzeuge des Connectors. Jede Anfrage bekommt eine Sitzung mit dem Google-Zugang der angemeldeten Person.
// Grundsatz beim Schreiben: nie überschreiben, nur ergänzen. Frisch lesen, neue Items/Seiten anhängen, unmittelbar
// vor dem Hochladen die Version prüfen und danach kontrollieren, dass das Neue angekommen ist; sonst neu versuchen.
"use strict";
const F = require("./format");
const { erstelleDrive, FOLDER } = require("./drive");

const APP = "https://imh-hannover.github.io/IMH-Notizbuch/";
const CHAT = process.env.CONNECTOR_CHAT_URL || "https://imh-chat.web.app";
class Fehler extends Error {}
const cache = new Map(); // Drive-Datei-ID → { version, rec } (über Anfragen hinweg, je Instanz)
const CACHE_MAX = 400;
const merke = (fid, version, rec) => { cache.delete(fid); cache.set(fid, { version: String(version), rec }); if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); };

const zeit = (ms) => ms ? new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" }) : "";
const tag = (ms) => new Date(ms).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
const link = (id, seite) => APP + "#n=" + encodeURIComponent(id) + (seite ? "&p=" + seite : "");
const idAus = (x) => { const s = String(x || "").trim(), m = /[#&]n=([^&\s]+)/.exec(s); return m ? decodeURIComponent(m[1]) : s.replace(/^notiz_|\.json$/g, ""); };
const fmtDue = (d) => d ? new Date(d.slice(0, 10) + "T12:00:00Z").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "UTC" }) : "";
const taskLabel = (title, due) => title + (due ? ` · fällig ${fmtDue(due)}` : "");
function parseSeiten(s, n) {
  if (!s) return null;
  const out = new Set();
  for (const teil of String(s).split(",")) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(teil); if (!m) continue;
    for (let i = +m[1]; i <= Math.min(n, +(m[2] || m[1])); i++) if (i >= 1) out.add(i);
  }
  return out;
}

function sitzung(ctx) {
  const D = erstelleDrive(ctx);
  let nbs = null;
  const libs = new Map(), idxs = new Map(), listen = new Map();

  /* ---------- Notizbücher, Bibliothek, Suchindex ---------- */
  async function notizbuecher() {
    if (nbs) return nbs;
    const [root, spaces] = await Promise.all([
      D.ordner("IMH Notizbuch", "root", false),
      D.list(`appProperties has { key='imhSpace' and value='1' } and trashed=false and mimeType='${FOLDER}'`, "id,name,appProperties,capabilities(canEdit)")
    ]);
    nbs = [...(root ? [{ id: root, name: "Persönlich", sp: "", canEdit: true }] : []),
      ...spaces.map((f) => ({ id: f.id, name: f.appProperties?.spaceName || f.name.replace(/^IMH Notizbuch – /, ""), sp: f.id, canEdit: f.capabilities?.canEdit !== false }))];
    if (!nbs.length) throw new Fehler("Kein IMH Notizbuch in Google Drive gefunden. Bitte die App einmal öffnen und mit Google anmelden: " + APP);
    return nbs;
  }
  async function notizbuch(name, pflicht = false) {
    const alle = await notizbuecher();
    if (!name) { if (pflicht) return alle.find((n) => !n.sp) || alle[0]; return null; }
    const q = F.norm(name);
    if (/^(personlich|privat|mein|eigen)/.test(q)) { const p = alle.find((n) => !n.sp); if (p) return p; }
    const t = alle.filter((n) => F.norm(n.name) === q);
    const u = t.length ? t : alle.filter((n) => F.norm(n.name).includes(q));
    if (u.length === 1) return u[0];
    throw new Fehler(u.length ? `Notizbuch „${name}“ ist nicht eindeutig: ${u.map((n) => n.name).join(", ")}` : `Notizbuch „${name}“ nicht gefunden. Vorhanden: ${alle.map((n) => n.name).join(", ")}`);
  }
  async function jsonDatei(nb, name) {
    const f = (await D.list(`'${nb.id}' in parents and name='${name}' and trashed=false`, "id,name,version"))[0];
    if (!f) return { file: null, data: null };
    try { return { file: f, data: await (await D.download(f.id)).json() }; } catch { return { file: f, data: null }; }
  }
  async function bibliothek(nb) {
    if (!libs.has(nb.id)) libs.set(nb.id, jsonDatei(nb, "_bibliothek.json"));
    return libs.get(nb.id);
  }
  async function suchindex(nb) {
    if (!idxs.has(nb.id)) idxs.set(nb.id, jsonDatei(nb, "_suche.json").then((x) => (x.data && x.data.notes) || {}));
    return idxs.get(nb.id);
  }
  const wurzelOrdner = (nb) => nb.sp ? "S" + nb.sp : "";
  function ordnerPfad(lib, fid) {
    const by = new Map(((lib && lib.folders) || []).map((f) => [f.id, f])), teile = [];
    let c = fid, g = 0;
    while (c && by.has(c) && g++ < 50) { teile.unshift(by.get(c).name); c = by.get(c).parent || ""; }
    return teile.join(" / ");
  }
  function ordnerListe(lib) {
    return ((lib && lib.folders) || []).filter((f) => !f.deleted && !f.isSpace).map((f) => ({ id: f.id, pfad: ordnerPfad(lib, f.id) })).sort((a, b) => a.pfad.localeCompare(b.pfad, "de"));
  }
  function ordnerFinden(lib, name) {
    const q = F.norm(name).replace(/\s*\/\s*/g, "/").replace(/^\/|\/$/g, "");
    const liste = ordnerListe(lib).map((f) => ({ ...f, n: F.norm(f.pfad).replace(/\s*\/\s*/g, "/") }));
    let t = liste.filter((f) => f.n === q);
    if (!t.length) t = liste.filter((f) => f.n.endsWith("/" + q));
    if (!t.length) t = liste.filter((f) => f.n.split("/").pop().includes(q));
    return t;
  }

  /* Neuen Ordner (auch verschachtelt „A / B“) in _bibliothek.json eintragen; die App übernimmt ihn beim nächsten Sync */
  async function ordnerAnlegen(nb, pfad) {
    const teile = String(pfad).split("/").map((x) => x.trim()).filter(Boolean);
    if (!teile.length) return wurzelOrdner(nb);
    for (let v = 0; v < 4; v++) {
      libs.delete(nb.id);
      const { file, data } = await bibliothek(nb);
      const lib = data || { hinweis: "Übersicht des IMH-Notizbuchs" + (nb.sp ? " (geteilt)" : "") + ". Vorschaubilder jeder Seite liegen im Ordner „Vorschau“.", folders: [], notes: [] };
      lib.folders = lib.folders || [];
      let parent = wurzelOrdner(nb), farbe = 5; const neu = [];
      for (const t of teile) {
        const da = lib.folders.find((f) => !f.deleted && (f.parent || wurzelOrdner(nb)) === (parent || wurzelOrdner(nb)) && F.norm(f.name) === F.norm(t));
        if (da) { parent = da.id; farbe = da.color ?? farbe; continue; }
        const now = Date.now(), rec = { id: F.uid(), name: t.slice(0, 80), parent, color: farbe, created: now, updated: now };
        lib.folders.push(rec); neu.push(rec.id); parent = rec.id;
      }
      if (!neu.length) return parent;
      const body = JSON.stringify(lib);
      if (file) {
        const vor = await D.meta(file.id, "id,version");
        if (String(vor.version) !== String(file.version)) continue;
        await D.update(file.id, body, "application/json");
      } else await D.create({ name: "_bibliothek.json", parents: [nb.id], mimeType: "application/json" }, body, "application/json");
      libs.delete(nb.id);
      const k = await bibliothek(nb);
      if (neu.every((id) => (k.data?.folders || []).some((f) => f.id === id))) return parent;
    }
    throw new Fehler("Der Ordner konnte nicht angelegt werden, weil die Bibliothek gerade gleichzeitig geändert wird. Bitte gleich noch einmal versuchen.");
  }
  async function zielOrdner(nb, ordner, anlegen) {
    if (!ordner) return wurzelOrdner(nb);
    const { data } = await bibliothek(nb), t = ordnerFinden(data, ordner);
    if (t.length === 1) return t[0].id;
    if (t.length > 1) throw new Fehler(`Ordner „${ordner}“ ist nicht eindeutig: ${t.map((f) => f.pfad).join(" | ")}`);
    if (anlegen) return ordnerAnlegen(nb, ordner);
    const alle = ordnerListe(data).map((f) => f.pfad);
    throw new Fehler(`Ordner „${ordner}“ gibt es in „${nb.name}“ nicht.` + (alle.length ? " Vorhanden: " + alle.slice(0, 60).join(" | ") : "") + " Mit ordner_anlegen: true wird er angelegt.");
  }

  /* ---------- Notizen ---------- */
  async function dateien(nb) {
    if (!listen.has(nb.id)) listen.set(nb.id, D.list(`'${nb.id}' in parents and trashed=false and name contains 'notiz_'`, "id,name,version,modifiedTime,description,lastModifyingUser(displayName,emailAddress)"));
    return listen.get(nb.id);
  }
  async function eintraege(nb) {
    const [fs, { data: lib }, idx] = await Promise.all([dateien(nb), bibliothek(nb), suchindex(nb)]);
    const ausLib = new Map(((lib && lib.notes) || []).map((n) => [n.id, n]));
    return fs.filter((f) => /^notiz_.+\.json$/.test(f.name)).map((f) => {
      const id = f.name.replace(/^notiz_|\.json$/g, ""), l = ausLib.get(id), x = idx[id];
      return { id, fileId: f.id, version: String(f.version), geaendert: Date.parse(f.modifiedTime) || 0, titel: (l && l.titel) || f.description || "(ohne Titel)", ordner: l ? l.ordner : null,
        seiten: l ? l.seiten : null, nb, idx: x && String(x.v) === String(f.version) ? x : null, idxAlt: x || null, tr: !!(x && x.tr), von: f.lastModifyingUser?.displayName || "" };
    });
  }
  async function ladeRec(e) {
    const c = cache.get(e.fileId);
    if (c && c.version === String(e.version)) return c.rec;
    const rec = await (await D.download(e.fileId)).json();
    merke(e.fileId, e.version, rec);
    return rec;
  }
  async function finde(notiz) {
    const id = idAus(notiz);
    if (!id) throw new Fehler("Bitte eine Notiz angeben (ID, Link oder Titel).");
    const alle = await notizbuecher();
    if (/^[a-z0-9]{6,20}$/i.test(id)) {
      const fs = await D.list(`name='notiz_${D.esc(id)}.json' and trashed=false`, "id,name,version,modifiedTime,description,parents");
      for (const f of fs) {
        const nb = alle.find((n) => (f.parents || []).includes(n.id));
        if (nb) return { id, fileId: f.id, version: String(f.version), geaendert: Date.parse(f.modifiedTime) || 0, titel: f.description || "", nb };
      }
    }
    // sonst über den Titel
    const q = F.norm(notiz), liste = (await Promise.all(alle.map(eintraege))).flat().filter((e) => !e.tr);
    let t = liste.filter((e) => F.norm(e.titel) === q);
    if (!t.length) t = liste.filter((e) => F.norm(e.titel).includes(q));
    if (t.length === 1) return t[0];
    if (t.length > 1) throw new Fehler(`Mehrere Notizen passen zu „${notiz}“: ` + t.slice(0, 10).map((e) => `${e.titel} (id ${e.id}, ${e.nb.name})`).join("; ") + ". Bitte die ID angeben.");
    throw new Fehler(`Notiz „${notiz}“ nicht gefunden.`);
  }

  /* Ergänzen mit Versionsprüfung: mutate(rec) hängt an und liefert die neuen Item-Strings */
  async function ergaenzen(e, mutate) {
    if (!e.nb.canEdit) throw new Fehler(`Im Notizbuch „${e.nb.name}“ darfst du nur lesen.`);
    for (let v = 0; v < 4; v++) {
      const m = await D.meta(e.fileId, "id,version");
      const rec = await (await D.download(e.fileId)).json();
      if (!rec || !Array.isArray(rec.pages)) throw new Fehler("Die Notizdatei ist nicht lesbar.");
      const neu = mutate(rec);
      rec.updated = Date.now(); rec.by = ctx.email;
      const vor = await D.meta(e.fileId, "id,version");
      if (String(vor.version) !== String(m.version)) continue; // inzwischen geändert: neu lesen
      const res = await D.update(e.fileId, JSON.stringify(rec), "application/json", { description: rec.title });
      const k = await (await D.download(e.fileId)).json();
      const da = new Set((k.pages || []).flatMap((p) => p.items || []));
      if (neu.every((s) => da.has(s))) { merke(e.fileId, res.version, k); return k; }
    }
    throw new Fehler("Die Notiz wird gerade an anderer Stelle gespeichert. Bitte gleich noch einmal versuchen – es wurde nichts überschrieben.");
  }
  async function neueNotiz({ titel, notizbuch: nbName, ordner, ordner_anlegen }, pages) {
    const nb = await notizbuch(nbName, true);
    if (!nb.canEdit) throw new Fehler(`Im Notizbuch „${nb.name}“ darfst du nur lesen.`);
    const folder = await zielOrdner(nb, ordner, !!ordner_anlegen);
    const now = Date.now(), id = F.uid();
    const rec = { v: 3, id, title: String(titel || "Notiz " + tag(now)).slice(0, 200), folder, created: now, updated: now, pinned: false, by: ctx.email, pages };
    const f = await D.create({ name: "notiz_" + id + ".json", appProperties: { noteId: id }, description: rec.title, parents: [nb.id], mimeType: "application/json" }, JSON.stringify(rec), "application/json");
    merke(f.id, f.version, rec);
    libs.delete(nb.id);
    const { data } = await bibliothek(nb);
    return { id, titel: rec.title, notizbuch: nb.name, ordner: ordnerPfad(data, folder) || "(oberste Ebene)", seiten: pages.length, link: link(id),
      hinweis: "Liegt in Google Drive. Die App zeigt die Notiz nach der nächsten Synchronisierung (beim Öffnen oder nach ein paar Sekunden)." };
  }

  /* ---------- Werkzeuge ---------- */
  async function auflisten(a) {
    const alle = await notizbuecher(), nbSel = a.notizbuch ? [await notizbuch(a.notizbuch)] : alle;
    let liste = (await Promise.all(nbSel.map(eintraege))).flat();
    liste = liste.filter((e) => a.papierkorb ? e.tr : !e.tr);
    if (a.ordner) { const q = F.norm(a.ordner); liste = liste.filter((e) => e.ordner != null && F.norm(e.ordner).includes(q)); }
    liste.sort((x, y) => y.geaendert - x.geaendert);
    const limit = Math.min(a.limit || 30, 200);
    const ordner = {};
    for (const nb of nbSel) { const { data } = await bibliothek(nb); ordner[nb.name] = ordnerListe(data).map((f) => f.pfad); }
    return {
      anzahl: liste.length,
      notizen: liste.slice(0, limit).map((e) => ({ id: e.id, titel: e.titel, notizbuch: e.nb.name, ordner: e.ordner ?? "(neu, noch nicht von der App einsortiert)", geaendert: zeit(e.geaendert), ...(e.von ? { von: e.von } : {}), ...(e.seiten ? { seiten: e.seiten } : {}), link: link(e.id) })),
      notizbuecher: alle.map((n) => n.name + (n.canEdit ? "" : " (nur lesen)")),
      ordner
    };
  }

  async function suchen(a) {
    const begriffe = F.norm(a.suche).split(/[^a-z0-9äöü@.\-]+/i).filter((w) => w.length > 1);
    if (!begriffe.length) throw new Fehler("Bitte einen Suchbegriff angeben.");
    const nbSel = a.notizbuch ? [await notizbuch(a.notizbuch)] : await notizbuecher();
    let liste = (await Promise.all(nbSel.map(eintraege))).flat().filter((e) => !e.tr);
    if (a.ordner) { const q = F.norm(a.ordner); liste = liste.filter((e) => e.ordner != null && F.norm(e.ordner).includes(q)); }
    // Notizen ohne aktuellen Suchindex selbst lesen (neueste zuerst, höchstens 60 je Suche; bereits gelesene liegen im Zwischenspeicher)
    liste.sort((x, y) => y.geaendert - x.geaendert);
    let gelesen = 0, ausgelassen = 0;
    await Promise.all(liste.map(async (e) => {
      if (e.idx) { e.text = e.idx.t || ""; return; }
      const c = cache.get(e.fileId);
      if (c && c.version === e.version) { e.text = F.suchtext(c.rec) + " " + (e.idxAlt?.t || ""); return; }
      if (gelesen >= 60) { e.text = e.idxAlt?.t || ""; ausgelassen++; return; }
      gelesen++;
      try { e.text = F.suchtext(await ladeRec(e)) + " " + (e.idxAlt?.t || ""); } catch { e.text = e.idxAlt?.t || ""; }
    }));
    const treffer = [];
    for (const e of liste) {
      const titel = F.norm(e.titel + " " + (e.ordner || "")), text = F.norm(e.text || "");
      let score = 0, alle = true;
      for (const b of begriffe) { const t = titel.includes(b), x = text.includes(b); if (!t && !x) alle = false; score += (t ? 3 : 0) + (x ? 1 : 0); }
      if (score) treffer.push({ e, score, alle });
    }
    const voll = treffer.filter((t) => t.alle), ergebnis = (voll.length ? voll : treffer).sort((x, y) => y.score - x.score || y.e.geaendert - x.e.geaendert).slice(0, Math.min(a.limit || 20, 100));
    const auszug = (e) => {
      const roh = String(e.text || ""), n = F.norm(roh); let i = -1;
      for (const b of begriffe) { i = n.indexOf(b); if (i >= 0) break; }
      if (i < 0) return "";
      return (i > 80 ? "…" : "") + roh.slice(Math.max(0, i - 80), i + 160).trim() + (i + 160 < roh.length ? "…" : "");
    };
    return {
      treffer: ergebnis.map(({ e }) => ({ id: e.id, titel: e.titel, notizbuch: e.nb.name, ordner: e.ordner ?? "", geaendert: zeit(e.geaendert), auszug: auszug(e), link: link(e.id) })),
      ...(voll.length ? {} : treffer.length ? { hinweis: "Keine Notiz enthält alle Begriffe; gezeigt werden Teiltreffer." } : {}),
      ...(ausgelassen ? { hinweis_index: `${ausgelassen} ältere Notizen ohne aktuellen Suchindex wurden nur nach Titel durchsucht.` } : {})
    };
  }

  async function lesen(a) {
    const e = await finde(a.notiz), rec = await ladeRec(e), { data: lib } = await bibliothek(e.nb), idx = (await suchindex(e.nb))[e.id] || {};
    const wahl = parseSeiten(a.seiten, rec.pages.length);
    const L = [];
    L.push("Titel: " + (rec.title || ""), `Notizbuch: ${e.nb.name} · Ordner: ${ordnerPfad(lib, rec.folder) || "(oberste Ebene)"}`,
      `Erstellt: ${zeit(rec.created)} · Geändert: ${zeit(rec.updated)}${rec.by ? " (" + rec.by + ")" : ""}${rec.trashed ? " · im Papierkorb der App" : ""}`, "Link: " + link(e.id), "ID: " + e.id);
    for (const d of rec.pd || []) L.push(`Pipedrive-Deal: ${d.title}${d.org ? " (" + d.org + ")" : ""}${d.id ? " – Deal " + d.id : ""}`);
    for (const d of rec.crm || []) if (!d.aus) L.push(`CRM-Deal: ${d.t}${d.p ? " (" + d.p + ")" : ""} – die Notiz wird als Kopie ins CRM übertragen (https://imh-crm.web.app/#karte/${d.id})`);
    const bilder = [];
    rec.pages.forEach((p, i) => {
      if (wahl && !wahl.has(i + 1)) return;
      const art = p.bg ? "Bild/PDF-Seite" : p.tpl && String(p.tpl).startsWith("f_") ? "Formular" : F.TPL_NAMEN[p.tpl || "grid"] || p.tpl;
      L.push("", `## Seite ${i + 1} (${art})`);
      if (p.tpl === "mindmap") { L.push(F.mindmapText(p)); }
      else {
        const items = (p.items || []).map(F.decodeItem).filter(Boolean);
        const texte = items.filter((x) => x.t === 2).sort((x, y) => x.y - y.y || x.x - y.x);
        for (const t of texte) L.push((t.task ? (t.task.done ? "☑ " : "☐ ") : t.box ? (t.box.d ? "☑ " : "☐ ") : "") + t.txt);
        const striche = items.filter((x) => x.t === 0).length;
        const hw = idx.hw && idx.hw[p.id];
        if (hw) L.push("[Handschrift, automatisch erkannt: " + hw + "]");
        else if (striche) L.push(`[Handschrift: ${striche} Striche, Text nicht erkannt – mit seiten_als_bild lesen]`);
        if (p.bg && !hw) L.push("[Hintergrund ist ein Bild bzw. eine PDF-Seite – Inhalt mit seiten_als_bild lesen]");
        if (!texte.length && !striche && !p.bg) L.push("(leer)");
      }
    });
    const auf = (rec.au || []).filter((x) => x.tr);
    if (auf.length) L.push("", "## Aufnahmen");
    auf.forEach((x, i) => {
      const s = x.tr.sum || {};
      L.push(`${i + 1}. ${s.titel || "Aufnahme"} – ${zeit(x.t0)}${x.dur ? ", " + Math.round(x.dur / 60) + " min" : ""}`);
      if (s.kurz) L.push("   Zusammenfassung: " + s.kurz);
      for (const [k, liste] of [["Wichtigste Punkte", s.punkte], ["Entscheidungen", s.entscheidungen], ["Offene Fragen", s.offen]]) if (liste?.length) L.push("   " + k + ":", ...liste.map((y) => "   - " + y));
      if (s.todos?.length) L.push("   To-dos:", ...s.todos.map((t) => "   - " + t.was + (t.wer ? " – " + t.wer : "") + (t.bis ? " (bis " + t.bis + ")" : "") + (t.chat ? " [in IMH Chat]" : "")));
      if (a.mit_abschrift && x.tr.segs?.length) L.push("   Abschrift:", ...x.tr.segs.map((g) => `   [${Math.floor(g[0] / 60)}:${String(Math.floor(g[0] % 60)).padStart(2, "0")}] ${g[1] ? g[1] + ": " : ""}${g[2]}`));
    });
    const inhalt = [{ type: "text", text: L.join("\n").replace(/\n{3,}/g, "\n\n") }];
    if (a.seiten_als_bild) {
      const prev = await D.ordner("Vorschau", e.nb.id, false);
      const fs = prev ? await D.list(`'${prev}' in parents and appProperties has { key='noteId' and value='${D.esc(e.id)}' } and trashed=false`, "id,name,appProperties") : [];
      const byPage = new Map(fs.map((f) => [f.appProperties?.pageId, f]));
      const ziel = rec.pages.map((p, i) => ({ p, i })).filter(({ i }) => !wahl || wahl.has(i + 1)).slice(0, 5);
      for (const { p, i } of ziel) {
        const f = byPage.get(p.id);
        if (!f) { bilder.push(`Seite ${i + 1}: noch kein Vorschaubild (die App erzeugt es beim nächsten Sync)`); continue; }
        const aktuell = f.appProperties?.h === F.hashStr(JSON.stringify([p.items, p.bg, p.tpl, p.paper, p.sc]));
        const buf = Buffer.from(await (await D.download(f.id)).arrayBuffer());
        inhalt.push({ type: "text", text: `Bild von Seite ${i + 1}${aktuell ? "" : " (Stand vor der letzten Änderung)"}:` }, { type: "image", data: buf.toString("base64"), mimeType: "image/jpeg" });
      }
      if (bilder.length) inhalt.push({ type: "text", text: bilder.join("\n") });
    }
    return { inhalt };
  }

  async function anlegen(a) {
    const pages = [];
    F.textAnhaengen(pages, a.text || "");
    if (!pages.length) pages.push(F.leereSeite());
    return neueNotiz(a, pages);
  }

  const baum = (a) => {
    const g = F.gliederungAusText(a.gliederung, a.titel);
    if (!g.text) g.text = a.titel || "Mindmap";
    return g;
  };
  const layout = (x) => x === "einseitig" ? "t" : x === "frei" ? "f" : "r";
  async function mindmapAnlegen(a) {
    const g = baum(a), { seite, knoten } = F.mindmapSeite(g, { layout: layout(a.anordnung) });
    if (!g.kinder.length) throw new Fehler("Die Gliederung hat keine Äste. Format: erste Zeile = Thema, darunter „- Ast“, eingerückt „  - Unterpunkt“.");
    if (a.notiz) {
      const e = await finde(a.notiz);
      const k = await ergaenzen(e, (rec) => { const s = F.mindmapSeite(g, { layout: layout(a.anordnung) }).seite; rec.pages.push(s); return s.items; });
      return { id: e.id, titel: k.title, seite: k.pages.length, knoten, link: link(e.id, k.pages.length) };
    }
    const r = await neueNotiz({ ...a, titel: a.titel || g.text }, [seite]);
    return { ...r, knoten };
  }

  async function notizErgaenzen(a) {
    if (!a.text && !a.gliederung) throw new Fehler("Bitte text oder gliederung angeben.");
    const e = await finde(a.notiz);
    let info = {};
    const k = await ergaenzen(e, (rec) => {
      const neu = [];
      if (a.text) {
        const vorher = new Map(rec.pages.map((p) => [p.id, (p.items || []).length]));
        if (a.neue_seite) rec.pages.push(F.leereSeite());
        const ger = F.textAnhaengen(rec.pages, a.text);
        for (const p of ger) neu.push(...p.items.slice(vorher.get(p.id) || 0));
        info.text_seiten = ger.map((p) => rec.pages.indexOf(p) + 1);
      }
      if (a.gliederung) { const s = F.mindmapSeite(baum(a), { layout: layout(a.anordnung) }).seite; rec.pages.push(s); neu.push(...s.items); info.mindmap_seite = rec.pages.length; }
      return neu;
    });
    return { id: e.id, titel: k.title, ...info, seiten: k.pages.length, link: link(e.id, info.text_seiten?.[0] || info.mindmap_seite) };
  }

  async function mindmapAusZusammenfassung(a) {
    const e = await finde(a.notiz), rec = await ladeRec(e);
    const auf = (rec.au || []).filter((x) => x.tr && x.tr.sum);
    if (!auf.length) throw new Fehler("Diese Notiz hat keine Aufnahme mit Zusammenfassung.");
    const x = a.aufnahme ? auf[a.aufnahme - 1] : auf[auf.length - 1];
    if (!x) throw new Fehler(`Aufnahme ${a.aufnahme} gibt es nicht (vorhanden: ${auf.length}).`);
    const g = F.gliederungAusZusammenfassung(x.tr.sum, x.t0 ? tag(x.t0) : "");
    const k = await ergaenzen(e, (r) => { const s = F.mindmapSeite(g, { layout: "r" }).seite; r.pages.push(s); return s.items; });
    return { id: e.id, titel: k.title, mindmap_seite: k.pages.length, gliederung: F.mindmapText(k.pages[k.pages.length - 1]), link: link(e.id, k.pages.length) };
  }

  async function chat(aktion, daten) {
    const r = await (ctx.fetch || fetch)(CHAT + "/notizbuch", { method: "POST", headers: { Authorization: "Bearer " + await ctx.token(), "Content-Type": "application/json" }, body: JSON.stringify({ aktion, ...daten }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Fehler("IMH Chat: " + (j.fehler || "nicht erreichbar (" + r.status + ")"));
    return j;
  }
  async function aufgabenAusNotiz(a) {
    if (!a.aufgaben?.length) throw new Fehler("Bitte mindestens eine Aufgabe angeben.");
    const e = await finde(a.notiz);
    const angelegt = [], fehler = [];
    for (const t of a.aufgaben.slice(0, 30)) {
      const frist = /^\d{4}-\d{2}-\d{2}$/.test(t.frist || "") ? t.frist : "";
      try {
        const r = await chat("anlegen", { titel: t.titel, notizen: [t.notizen || "", `Aus der Notiz „${e.titel}“: ${link(e.id)}`].filter(Boolean).join("\n"), frist, zustaendig: t.zustaendig || "", liste: t.liste || "" });
        angelegt.push({ titel: t.titel, frist, id: r.id, zustaendig: r.zustaendig || t.zustaendig || "ich", link: CHAT + "/#aufgabe-" + encodeURIComponent(r.id) });
      } catch (x) { fehler.push({ titel: t.titel, fehler: x.message }); }
    }
    let seite = null;
    if (angelegt.length && a.plaketten !== false) {
      const k = await ergaenzen(e, (rec) => {
        const vorher = new Map(rec.pages.map((p) => [p.id, (p.items || []).length]));
        const ger = F.textAnhaengen(rec.pages, "# Aufgaben in IMH Chat", { aufgaben: angelegt.map((x) => ({ label: taskLabel(x.titel, x.frist), task: { id: x.id, l: "chat", due: x.frist } })) });
        seite = rec.pages.indexOf(ger[0]) + 1;
        return ger.flatMap((p) => p.items.slice(vorher.get(p.id) || 0));
      });
      seite = seite || k.pages.length;
    }
    return { angelegt, ...(fehler.length ? { fehler } : {}), ...(seite ? { plaketten_auf_seite: seite, link: link(e.id, seite) } : {}) };
  }

  /* ---------- PDF: Notiz an IMH Chat, PDF in das Notizbuch ---------- */
  // Auftrag für die App („_auftrag_*.json“ im Ordner „IMH Notizbuch“): ein Gerät mit offener App führt ihn nach dem nächsten Sync aus
  async function auftrag(job) {
    const nb = (await notizbuecher()).find((n) => !n.sp);
    if (!nb) throw new Fehler("Kein persönliches IMH Notizbuch in Google Drive gefunden. Bitte die App einmal öffnen: " + APP);
    const name = `_auftrag_claude_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.json`;
    const f = await D.create({ name, parents: [nb.id], mimeType: "application/json", appProperties: { st: "offen" } }, JSON.stringify({ v: 1, von: "Claude-Connector", ...job }), "application/json");
    return { auftrag: f.id };
  }
  async function chatZiel(a) {
    if (!a.chat && !a.person) throw new Fehler("Bitte chat (Name des Chats) oder person (Name oder E-Mail) angeben.");
    const d = await chat("chats", {}), chats = d.chats || [], leute = (d.personen || []).filter((p) => !p.ich && !p.inaktiv);
    const wahl = (liste, q, felder) => { const n = F.norm(q); let t = liste.filter((x) => felder.some((k) => F.norm(x[k]) === n)); if (!t.length) t = liste.filter((x) => felder.some((k) => F.norm(x[k]).includes(n))); return t; };
    if (a.chat) {
      const t = wahl(chats, a.chat, ["name"]);
      if (t.length === 1) return { ziel: { chat: t[0].id }, name: t[0].name };
      if (!t.length) { const p = wahl(leute, a.chat, ["name", "email"]); if (p.length === 1) return { ziel: { person: p[0].email }, name: p[0].name }; }
      throw new Fehler(t.length ? `Mehrere Chats passen zu „${a.chat}“: ${t.slice(0, 10).map((c) => c.name).join(", ")}` : `Chat „${a.chat}“ nicht gefunden. Vorhanden u. a.: ${chats.slice(0, 25).map((c) => c.name).join(", ")}`);
    }
    const p = wahl(leute, a.person, ["name", "email"]);
    if (p.length === 1) return { ziel: { person: p[0].email }, name: p[0].name };
    throw new Fehler(p.length ? `Mehrere Personen passen zu „${a.person}“: ${p.slice(0, 10).map((x) => x.name + " <" + x.email + ">").join(", ")}` : `Person „${a.person}“ nicht in IMH Chat gefunden.`);
  }
  // Die App legt von jeder Notiz eine PDF-Kopie in Drive ab (persönlich: „IMH Notizbuch/PDF“, geteilt: „Kundenakte PDF“), appProperty imhNote=<id>
  async function notizSenden(a) {
    const e = await finde(a.notiz), rec = await ladeRec(e), ziel = await chatZiel(a);
    const kopien = (await D.list(`appProperties has { key='imhNote' and value='${D.esc(e.id)}' } and mimeType='application/pdf' and trashed=false`, "id,name,size,modifiedTime,appProperties"))
      .sort((x, y) => Date.parse(y.modifiedTime) - Date.parse(x.modifiedTime));
    const k = kopien[0], ap = k?.appProperties || {};
    const aktuell = !!k && (ap.u === String(rec.updated) || (ap.h && ap.h === F.hashStr(JSON.stringify([rec.title, rec.pages]))) || Date.parse(k.modifiedTime) >= (rec.updated || 0));
    const groesse = k ? +k.size || 0 : 0;
    if (k && (aktuell || a.sofort) && groesse <= 20 * 1048576) {
      const buf = Buffer.from(await (await D.download(k.id)).arrayBuffer());
      const name = (rec.title || "Notiz").replace(/[\\/:*?"<>|#]/g, "-").slice(0, 100) + ".pdf";
      const r = await chat("senden", { ...ziel.ziel, name, base64: buf.toString("base64"), text: a.text || "" });
      return { gesendet: true, an: r.chat || ziel.name, datei: name, groesse_mb: +(buf.length / 1048576).toFixed(1), stand: zeit(Date.parse(k.modifiedTime)), ...(aktuell ? {} : { hinweis: "Gesendet wurde die letzte PDF-Kopie; die Notiz wurde danach noch geändert." }), ...(r.chatId ? { link: CHAT + "/#" + r.chatId } : {}) };
    }
    if (k && groesse > 20 * 1048576) throw new Fehler(`Das PDF ist ${(groesse / 1048576).toFixed(0)} MB groß; IMH Chat nimmt höchstens 20 MB. Bitte nur einzelne Seiten aus der App teilen.`);
    const j = await auftrag({ titel: "Senden über Claude", min: 4, pdfSenden: [{ notiz: e.id, titel: rec.title, ...ziel.ziel, text: a.text || "" }] });
    return { gesendet: false, geplant: true, an: ziel.name, ...j,
      hinweis: (k ? "Die PDF-Kopie in Drive ist älter als die letzte Änderung." : "Für diese Notiz liegt noch keine PDF-Kopie in Drive.") + " Die App erstellt das aktuelle PDF und sendet es, sobald sie auf einem Gerät geöffnet ist (meist innerhalb von Sekunden, wenn sie gerade offen ist)." + (k ? " Mit sofort: true geht stattdessen sofort die ältere Kopie raus." : "") };
  }
  const driveId = (x) => { const t = String(x || "").trim(), m = /\/d\/([\w-]{15,})/.exec(t) || /[?&]id=([\w-]{15,})/.exec(t); return m ? m[1] : /^[\w-]+$/.test(t) ? t : ""; };
  async function pdfImportieren(a) {
    const nb = (await notizbuecher()).find((n) => !n.sp);
    if (!nb) throw new Fehler("Kein persönliches IMH Notizbuch in Google Drive gefunden. Bitte die App einmal öffnen: " + APP);
    let datei, name;
    if (a.drive) {
      const id = driveId(a.drive); if (!id) throw new Fehler("drive muss ein Google-Drive-Link oder eine Datei-ID sein.");
      let m; try { m = await D.meta(id, "id,name,mimeType,size,trashed"); } catch { throw new Fehler("Die Datei ist in Google Drive nicht erreichbar (Link prüfen oder Zugriff fehlt)."); }
      if (m.trashed) throw new Fehler("Die Datei liegt im Drive-Papierkorb.");
      if (m.mimeType !== "application/pdf" && !/^image\//.test(m.mimeType)) throw new Fehler(`„${m.name}“ ist kein PDF und kein Bild (${m.mimeType}).`);
      datei = m.id; name = m.name;
    } else if (a.base64) {
      const buf = Buffer.from(String(a.base64).replace(/^data:[^,]*,/, ""), "base64");
      if (buf.length < 8) throw new Fehler("base64 ist leer oder ungültig.");
      if (buf.length > 40 * 1048576) throw new Fehler("Die Datei ist größer als 40 MB.");
      const pdf = buf.slice(0, 5).toString() === "%PDF-"; name = String(a.name || (a.titel || "Import") + (pdf ? ".pdf" : ".jpg")).slice(0, 150);
      const typ = pdf ? "application/pdf" : /\.png$/i.test(name) ? "image/png" : "image/jpeg";
      const ein = await D.ordner("Eingang", nb.id);
      datei = (await D.create({ name, parents: [ein], mimeType: typ, description: "Über Claude in das Notizbuch übernommen" }, buf, typ)).id;
    } else throw new Fehler("Bitte drive (Link/ID einer Datei in Google Drive) oder base64 mit name angeben. Mail-Anhänge und Chat-Dateien vorher in Drive speichern und den Link übergeben.");
    let pfad = [];
    if (a.ordner) {
      const { data } = await bibliothek(nb), t = ordnerFinden(data, a.ordner);
      if (t.length === 1) pfad = t[0].pfad.split(" / ");
      else if (t.length > 1) throw new Fehler(`Ordner „${a.ordner}“ ist nicht eindeutig: ${t.map((f) => f.pfad).join(" | ")}`);
      else if (a.ordner_anlegen) pfad = String(a.ordner).split("/").map((x) => x.trim()).filter(Boolean);
      else throw new Fehler(`Ordner „${a.ordner}“ gibt es im persönlichen Notizbuch nicht. Mit ordner_anlegen: true wird er angelegt.`);
    }
    const titel = String(a.titel || name.replace(/\.[a-z0-9]{2,4}$/i, "")).slice(0, 200);
    const j = await auftrag({ titel: "Import über Claude", importe: [{ datei, titel, pfad, name, ts: Date.now() }] });
    return { geplant: true, titel, ordner: pfad.join(" / ") || "(oberste Ebene)", datei_in_drive: "https://drive.google.com/file/d/" + datei, ...j,
      hinweis: "Die App wandelt die Datei beim nächsten Sync auf einem Gerät mit geöffneter App in eine Notiz mit beschreibbaren Seiten um (bei offener App meist in Sekunden). Danach mit notizen_suchen finden." };
  }

  return { auflisten, suchen, lesen, anlegen, mindmapAnlegen, notizErgaenzen, mindmapAusZusammenfassung, aufgabenAusNotiz, notizSenden, pdfImportieren };
}

module.exports = { sitzung, Fehler, parseSeiten, idAus, _cache: cache };
