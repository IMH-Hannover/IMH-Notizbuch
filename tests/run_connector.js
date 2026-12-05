// Connector und App zusammen: Der Connector (connector/src) schreibt in dasselbe nachgebaute Drive, die App übernimmt es.
// Aufruf aus einem Arbeitsordner außerhalb des Repos (Screenshots landen dort): node /home/user/IMH-Notizbuch/tests/run_connector.js
const { chromium } = require('playwright'); const M = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const W = require(path.join(ROOT, 'connector/src/werkzeuge'));
const EXPOSE = 'Object.assign(window,{state,Sync,Ocr,createNote,closeNote,openNote,mmLayout,mmItems,openTranscript,E,metaOf,fullText,saveNote});';
async function serve(route) {
  const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  const ext = path.extname(f); let body = fs.readFileSync(f);
  if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); body = t.slice(0, i) + EXPOSE + t.slice(i); }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' });
}
let fehler = 0;
const ok = (name, cond, extra = '') => { if (!cond) fehler++; console.log((cond ? 'OK   ' : 'FEHL ') + name + (extra && !cond ? ' – ' + extra : '')); };
async function driveFetch(url, opts = {}) {
  const body = opts.body == null ? null : Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(String(opts.body)); let out;
  await M.handle({ request: () => ({ url: () => String(url), method: () => opts.method || 'GET', headers: () => Object.fromEntries(Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v])), postData: () => body && body.toString('utf8'), postDataBuffer: () => body }), fulfill: (r) => { out = r; } });
  return new Response(out.body, { status: out.status || 200, headers: { 'Content-Type': out.contentType || 'application/json' } });
}
const C = () => W.sitzung({ email: 'jan@imh-hannover.de', token: async () => 'tok', fetch: driveFetch }); // neue Sitzung = frischer Stand

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('init')) { sessionStorage.setItem('init', '1'); localStorage.setItem('imh:cloud', '1'); localStorage.setItem('imh:cloudasked', '1'); } });
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: M.GIS })); await ctx.route('https://www.googleapis.com/**', M.handle);
  await ctx.route('https://vision.googleapis.com/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ responses: [{ fullTextAnnotation: { text: 'Kunde Wiesingstraße Rückruf' } }] }) }));
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));

  // 1) Handschrift in der App → erkannt → Suchindex in Drive → Connector findet und liest sie
  await p.evaluate(() => createNote('Handnotiz')); await p.waitForTimeout(900);
  const box = await p.locator('#stage').boundingBox();
  for (let k = 0; k < 3; k++) { await p.mouse.move(box.x + 200 + k * 60, box.y + 200); await p.mouse.down(); for (let i = 0; i < 20; i++) await p.mouse.move(box.x + 200 + k * 60 + i * 2, box.y + 200 + Math.sin(i / 2) * 15); await p.mouse.up(); }
  await p.waitForTimeout(400); await p.evaluate(() => closeNote()); await p.waitForTimeout(800);
  await p.evaluate(() => Sync.run()); await p.evaluate(() => Ocr.run()); await p.evaluate(() => Sync.run());
  const idx = [...M.files.values()].find((f) => f.name === '_suche.json');
  const idxJ = idx && JSON.parse(idx.content.toString()), handId = await p.evaluate(() => [...state.notes.values()].find((m) => m.title === 'Handnotiz')?.id);
  ok('App schreibt _suche.json mit erkannter Handschrift je Seite', !!idxJ?.notes[handId]?.hw && /Wiesingstra/.test(Object.values(idxJ.notes[handId].hw)[0]), JSON.stringify(idxJ).slice(0, 300));
  let r = await C().suchen({ suche: 'wiesingstrasse' });
  ok('Connector findet die Handschrift', r.treffer[0]?.id === handId, JSON.stringify(r));
  r = await C().lesen({ notiz: handId });
  ok('Connector liest die erkannte Handschrift', /Handschrift, automatisch erkannt: Kunde Wiesingstraße/.test(r.inhalt[0].text), r.inhalt[0].text);
  const verIdx = idx.version; await p.evaluate(() => Sync.run());
  ok('Suchindex wird ohne Änderung nicht neu geschrieben', idx.version === verIdx);

  // 2) Connector legt Notiz (neuer Ordner) und Mindmap an → App übernimmt sie
  const t = await C().anlegen({ titel: 'Von Claude', text: '# Protokoll Baubesprechung\nTeilnehmer: Jan, Vlad\n\n- Gerüst ab Montag\n- Dachdecker beauftragen\n\nNächster Termin am 12.12. vor Ort.', ordner: 'Projekte / Bau', ordner_anlegen: true });
  const m = await C().mindmapAnlegen({ gliederung: 'Bauprojekt\n- Planung !\n  - Statik\n  - Genehmigung ?\n- Ausführung\n  - Gerüst ✓\n  - Dach\n- Kosten — Notiz: Budget 80 T€', ordner: 'Projekte' });
  await p.evaluate(() => Sync.run()); await p.waitForTimeout(500); await p.evaluate(() => Sync.run());
  const app = await p.evaluate(({ a, b }) => {
    const ma = state.notes.get(a), mb = state.notes.get(b), path = (id) => { const o = []; let c = id; while (c && state.folders.get(c)) { o.unshift(state.folders.get(c).name); c = state.folders.get(c).parent; } return o.join(' / '); };
    return { a: ma && { title: ma.title, ordner: path(ma.folder), ft: ma.ft }, b: mb && { title: mb.title, ordner: path(mb.folder) } };
  }, { a: t.id, b: m.id });
  ok('App übernimmt Notiz samt neuem Ordner', app.a?.title === 'Von Claude' && app.a.ordner === 'Projekte / Bau', JSON.stringify(app));
  ok('App-Suche findet den Text der Connector-Notiz', /Dachdecker beauftragen/.test(app.a?.ft || ''));
  ok('App übernimmt Mindmap', app.b?.title === 'Bauprojekt' && app.b.ordner === 'Projekte', JSON.stringify(app));
  const prevs = [...M.files.values()].filter((f) => f.appProperties?.noteId === t.id && f.mimeType === 'image/jpeg');
  ok('App erzeugt Vorschaubilder für die Connector-Notiz', prevs.length === 1, String(prevs.length));
  await p.evaluate((id) => openNote(id), t.id); await p.waitForTimeout(1200);
  await p.screenshot({ path: 'connector_text.png' });
  await p.evaluate(() => closeNote()); await p.waitForTimeout(400);
  await p.evaluate((id) => openNote(id), m.id); await p.waitForTimeout(1200);
  const L = await p.evaluate(() => { const pg = state.note.pages[0], L = mmLayout(pg); return { n: L.list.length, mode: L.mode, links: L.list.filter((N) => N.lv === 1).map((N) => N.dir) }; });
  ok('Mindmap in der App: 8 Knoten, Äste auf beiden Seiten', L.n === 8 && L.links.includes(1) && L.links.includes(-1), JSON.stringify(L));
  await p.screenshot({ path: 'connector_mindmap.png' });
  await p.evaluate(() => closeNote()); await p.waitForTimeout(400);

  // 3) Gleichzeitig: App hat ungespeicherte lokale Änderung, Connector ergänzt → nach Sync ist beides da
  await p.evaluate((id) => openNote(id), t.id); await p.waitForTimeout(900);
  await p.evaluate(() => { const pg = state.note.pages[0]; pg.items.push({ t: 2, x: 95, y: 900, w: 600, z: 22, c: '#1b1f24', txt: 'Lokal in der App' }); pg.dirty = true; return saveNote(state.note); });
  await C().notizErgaenzen({ notiz: t.id, text: 'Nachtrag von Claude' });
  await p.evaluate(() => Sync.run()); await p.waitForTimeout(500); await p.evaluate(() => Sync.run()); await p.waitForTimeout(500);
  const both = await p.evaluate(() => state.note.pages.flatMap((pg) => pg.items).filter((i) => i.t === 2).map((i) => i.txt));
  const fileTxt = JSON.parse([...M.files.values()].find((f) => f.name === 'notiz_' + t.id + '.json').content.toString()).pages.flatMap((pg) => pg.items).filter((s) => s[0] === 'T').map((s) => JSON.parse(s.slice(1)).txt);
  ok('Zusammenführen: App-Änderung und Connector-Nachtrag beide erhalten (App und Drive)', both.includes('Lokal in der App') && both.includes('Nachtrag von Claude') && fileTxt.includes('Lokal in der App') && fileTxt.includes('Nachtrag von Claude'), JSON.stringify({ both, fileTxt }));

  // 4) Knopf „Als Mindmap“ in der Zusammenfassung
  await p.evaluate(() => { const a = { id: 'au1', t0: Date.now(), dur: 300, tr: { segs: [], sum: { titel: 'Telefonat Bank', kurz: 'Finanzierung steht.', punkte: ['Zins 3,1 %', 'Laufzeit 15 Jahre'], todos: [{ was: 'Unterlagen schicken', wer: 'Jan', bis: 'Freitag' }], entscheidungen: ['Angebot annehmen'], offen: ['Sondertilgung?'] } } }; state.note.au = [a]; openTranscript(a); });
  await p.waitForTimeout(300);
  ok('Knopf „Als Mindmap“ vorhanden', await p.locator('.trsheet button:has-text("Als Mindmap")').count() === 1);
  await p.click('.trsheet button:has-text("Als Mindmap")'); await p.waitForTimeout(1200);
  const S = await p.evaluate(() => { const pg = state.note.pages[E.currentPageIndex()], L = mmLayout(pg); return { tpl: pg.tpl, n: L.list.length, root: L.list.find((N) => N.lv === 0)?.n.tx, äste: L.list.filter((N) => N.lv === 1).map((N) => N.n.tx + (N.n.s || '')) }; });
  ok('Mindmap aus Zusammenfassung in der App', S.tpl === 'mindmap' && S.n === 10 && /^Telefonat Bank/.test(S.root) && S.äste.join() === 'Kernpunkte,To-dos2,Entscheidungen1,Offene Fragen3', JSON.stringify(S));
  await p.screenshot({ path: 'connector_mm_zusammenfassung.png' });
  await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
  const nachUndo = await p.evaluate(() => { const pg = state.note.pages.find((x) => x.tpl === 'mindmap'); return JSON.stringify({ seiten: state.note.pages.length, idx: E.currentPageIndex(), view: state.view, n: pg ? mmItems(pg).nodes.size : -1 }); });
  ok('Rückgängig entfernt die erzeugten Knoten (zentrales Thema bleibt)', JSON.parse(nachUndo).n <= 1, nachUndo);

  ok('Keine Fehler in der App', !p.errs.length, p.errs.join(' | '));
  await b.close();
  console.log(fehler ? `\n${fehler} Fehler` : '\nAlles OK');
  process.exit(fehler ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
