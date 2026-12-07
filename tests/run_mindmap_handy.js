// Mindmap-Seitentyp: Stift (Tablet) und Maus/Tastatur (PC). Aufruf aus einem Arbeitsordner außerhalb des Repos.
const { chromium } = require('playwright'); const { handle, GIS } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EXPOSE = 'Object.assign(window,{state,MMS,mmShow,mmTasksSheet,mmLinkAt,replaceItems,mmFinishLink,mmIdeas,mmToText,mmFocus,mmMake,Cloud,undo,mmLayout,mmItems,mmItem,mmRect,mmAdd,mmUpdate,encodeItem,decodeItem,merge3,createNote,formPages,E,undo,fullText,Ocr,paintPage,mmOutline,Cloud,metaOf});';
async function serve(route) {
  const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  const ext = path.extname(f); let body = fs.readFileSync(f);
  if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); body = t.slice(0, i) + EXPOSE + t.slice(i); }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' });
}
const ok = (name, cond, extra = '') => console.log((cond ? 'OK   ' : 'FEHL ') + name + (extra ? ' – ' + extra : ''));
// Zeiger-Ereignisse mit pointerType (Stift / Maus / Finger) direkt an die Zeichenfläche
async function ptr(p, type, pts, opt = {}) {
  await p.evaluate(({ type, pts, opt }) => {
    const st = document.getElementById('stage'), r = st.getBoundingClientRect(), id = 7 + Math.floor(Math.random() * 1000);
    const ev = (k, [x, y]) => new PointerEvent(k, { bubbles: true, cancelable: true, pointerId: id, pointerType: type, isPrimary: true, clientX: r.left + x, clientY: r.top + y, button: 0, buttons: k === 'pointerup' ? 0 : 1, pressure: k === 'pointerup' ? 0 : 0.5, width: 1, height: 1 });
    const tgt = document.elementFromPoint(r.left + pts[0][0], r.top + pts[0][1]) || st;
    tgt.dispatchEvent(ev('pointerdown', pts[0])); for (const q of pts.slice(1)) st.dispatchEvent(ev('pointermove', q)); st.dispatchEvent(ev('pointerup', pts[pts.length - 1]));
  }, { type, pts, opt });
}
const scribble = (x, y, w) => { const out = []; for (let i = 0; i <= 24; i++) out.push([x + i * w / 24, y + Math.sin(i / 2) * 9]); return out; };
const scr = (p, id) => p.evaluate((id) => { const pg = state.note.pages[0], r = mmRect(pg, id); const [a, b] = E.toScreen(pg, r[0], r[1]), [c, d] = E.toScreen(pg, r[2], r[3]), q = document.getElementById('stage').getBoundingClientRect(); return { x: (a + c) / 2, y: (b + d) / 2, x0: a, y0: b, x1: c, y1: d, X: q.left + (a + c) / 2, Y: q.top + (b + d) / 2 }; }, id);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  await ctx.route('https://vision.googleapis.com/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ responses: [{ fullTextAnnotation: { text: 'Kunde Müller' } }] }) }));
  const gem = (o) => ({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof o === 'string' ? o : JSON.stringify(o) }] } }] }) });
  await ctx.route(/aiplatform\.googleapis\.com/, (r) => { const u = r.request().url(); if (r.request().method() === 'GET') return r.fulfill({ contentType: 'application/json', body: '{"publisherModels":[]}' });
    const t = r.request().postData() || '';
    if (t.includes('Antworte nur mit OK')) return r.fulfill(gem('OK'));
    if (t.includes('Schlage 3 bis 5')) return r.fulfill(gem({ punkte: ['Zinsbindung prüfen', 'Eigenkapital klären', 'KfW-Förderung'] }));
    if (t.includes('Erstelle aus')) return r.fulfill(gem({ titel: 'Objekt Linden', aeste: [{ t: 'Lage', unter: [{ t: 'ÖPNV gut' }] }, { t: 'Zustand', unter: [{ t: 'Dach neu', unter: ['2019'] }] }, { t: 'Preis', unter: [{ t: '480 T€' }] }] }));
    return r.fulfill(gem('{}')); });
  const chat = [];
  await ctx.route('https://imh-chat.web.app/notizbuch', (r) => { const b = JSON.parse(r.request().postData()); chat.push(b);
    if (b.aktion === 'start') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ich: 'u1', listen: [], personen: [{ email: 'jan@imh-hannover.de', name: 'Jan Jansen' }] }) });
    if (b.aktion === 'anlegen') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ angelegt: true, id: 'A' + chat.length, zustaendig: 'Ich Selbst (ich)' }) });
    if (b.aktion === 'erledigt') return r.fulfill({ contentType: 'application/json', body: '{"geaendert":true}' });
    r.fulfill({ status: 400, contentType: 'application/json', body: '{}' }); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  await p.evaluate(() => document.querySelector('.newfab').click()); await p.waitForTimeout(300);
  await p.click('.scrim .pickgrid button:has-text("Mindmap")'); await p.waitForTimeout(1200);
  const RID = await p.evaluate(() => 'r' + state.note.pages[0].id);
  ok('Leiste ohne Auswahl kompakt', await p.locator('.mmbar .mmb').count() === 4);
  let R = await scr(p, RID);
  await ptr(p, 'touch', [[R.x, R.y]]); await p.waitForTimeout(150);
  const box = await p.evaluate(() => { const i = document.querySelector('.mmtext'); return i && { ...i.getBoundingClientRect().toJSON(), f: document.activeElement === i }; });
  ok('Finger-Tipp öffnet Eingabe direkt auf der Blase', box && box.f && Math.abs(box.x + box.width / 2 - R.X) < 4 && Math.abs(box.y + box.height / 2 - R.Y) < 4, JSON.stringify(box));
  await p.keyboard.type('Projekt Nord'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  ok('Enter = fertig, Text in der Blase', await p.evaluate((id) => mmItem(state.note.pages[0], id).tx, RID) === 'Projekt Nord' && await p.locator('.mmtext').count() === 0);
  ok('Leiste bei Auswahl: Text, Farbe, KI-Ideen, Löschen, Mehr', (await p.locator('.mmbar .mmb small').allTextContents()).join(',') === 'Text,Farbe,KI-Ideen,Löschen,Mehr');
  R = await scr(p, RID); await ptr(p, 'touch', [[R.x1 + 24, R.y]]); await p.waitForTimeout(200);
  ok('„+“ mit Finger: neuer Knoten mit Eingabe', await p.locator('.mmtext').count() === 1);
  await p.keyboard.type('Finanzierung'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  await p.screenshot({ path: 'mindmap-handy-1.png' });
  const c1 = await p.evaluate(() => MMS.sel.id);
  await p.click('.mmbar .mmb[aria-label=Mehr]'); await p.waitForTimeout(200);
  await p.screenshot({ path: 'mindmap-handy-mehr.png' });
  await p.click('.mmmore .mmb[aria-label=Anordnung]'); await p.waitForTimeout(200);
  await p.click('.mmopt:has-text("Frei")'); await p.waitForTimeout(200);
  let C = await scr(p, c1), R0 = await scr(p, RID);
  await p.evaluate(({ pts }) => new Promise((res) => { // Finger aufsetzen, kurz halten, dann ziehen (wie echt)
    const st = document.getElementById('stage'), r = st.getBoundingClientRect(), ev = (k, [x, y]) => new PointerEvent(k, { bubbles: true, cancelable: true, pointerId: 91, pointerType: 'touch', isPrimary: true, clientX: r.left + x, clientY: r.top + y, buttons: k === 'pointerup' ? 0 : 1, width: 1, height: 1 });
    (document.elementFromPoint(r.left + pts[0][0], r.top + pts[0][1]) || st).dispatchEvent(ev('pointerdown', pts[0]));
    setTimeout(() => { for (const q of pts.slice(1)) st.dispatchEvent(ev('pointermove', q)); st.dispatchEvent(ev('pointerup', pts[pts.length - 1])); res(); }, 250);
  }), { pts: [[C.x, C.y], [C.x + 5, C.y + 20], [C.x + 10, C.y + 60], [C.x + 10, C.y + 120]] }); await p.waitForTimeout(150);
  const C2 = await scr(p, c1), R2 = await scr(p, RID), dy = (C2.y - R2.y) - (C.y - R0.y);
  ok('Finger zieht Knoten frei (Anordnung Frei)', Math.abs(dy - 120) < 8, Math.round(dy) + ' px');
  await p.screenshot({ path: 'mindmap-handy-frei.png' });
  // Weit nach unten wischen: keine neue Seite
  await ptr(p, 'touch', [[200, 700], [200, 500], [200, 300], [200, 100], [200, 20]]); await p.waitForTimeout(100);
  await ptr(p, 'touch', [[200, 700], [200, 500], [200, 300], [200, 100], [200, 20]]); await p.waitForTimeout(500);
  ok('Hochschieben legt keine zweite Seite an', await p.evaluate(() => state.note.pages.length) === 1);
  // --- Neue Funktionen: KI-Ideen, Handschrift → Text, Fokus, Mindmap aus Text
  const cl = await p.evaluate(async () => { try { if (!Cloud.on()) await Cloud.enable(); } catch (e) { return 'err ' + (e.code || e); } return Cloud.on(); });
  const fin = await p.evaluate(() => [...mmItems(state.note.pages[0]).nodes.values()].find((n) => n.tx === 'Finanzierung').id);
  await p.evaluate((id) => mmIdeas(state.note.pages[0], id, 'ideen'), fin); await p.waitForTimeout(300);
  const kids = await p.evaluate((id) => [...mmItems(state.note.pages[0]).nodes.values()].filter((n) => n.pa === id).map((n) => n.tx), fin);
  ok('KI-Ideen hängen Vorschläge an den Knoten', kids.length === 3 && kids.includes('KfW-Förderung'), 'Cloud ' + cl + ' ' + JSON.stringify(kids));
  await p.evaluate(() => undo()); await p.waitForTimeout(100);
  ok('Rückgängig nimmt die Vorschläge zurück', await p.evaluate((id) => [...mmItems(state.note.pages[0]).nodes.values()].filter((n) => n.pa === id).length, fin) === 0);
  const hw = await p.evaluate(() => { const pg = state.note.pages[0], n = mmAdd(pg, 'r' + pg.id, { sd: -1 }); mmUpdate(pg, n.id, { ink: [decodeItem(encodeItem({ t: 0, c: '#000', w: 2, pt: 0, p: [0, 0, 0.5, 30, 5, 0.5, 60, 0, 0.5] }))] }); return n.id; });
  await p.evaluate((id) => mmToText(state.note.pages[0], [id]), hw); await p.waitForTimeout(200);
  const hwn = await p.evaluate((id) => { const n = mmItem(state.note.pages[0], id); return { tx: n.tx, ink: n.ink.length }; }, hw);
  ok('Handschrift → Text im Knoten', hwn.tx === 'Kunde Müller' && hwn.ink === 0, JSON.stringify(hwn));
  await p.evaluate((id) => mmFocus(state.note.pages[0], id), fin); await p.waitForTimeout(300);
  const fo = await p.evaluate(() => { const L = mmLayout(state.note.pages[0]); return { vis: L.list.map((N) => N.n.tx || ''), bar: [...document.querySelectorAll('.mmbar .mmb small')].map((x) => x.textContent) }; });
  await p.screenshot({ path: 'mindmap-handy-fokus.png' });
  ok('Fokus zeigt nur den Ast, „Ganze Map“ in der Leiste', fo.vis.length === 1 && fo.vis[0] === 'Finanzierung' && fo.bar.includes('Ganze Map'), JSON.stringify(fo));
  await p.evaluate(() => { MMS.sel = null; mmFocus(null); }); await p.waitForTimeout(200);
  ok('Fokus aus: ganze Map wieder da', await p.evaluate(() => mmLayout(state.note.pages[0]).list.length) === 3);
  await p.evaluate(() => mmMake(state.note.pages[0], 'Besichtigung Objekt Linden: Lage gut, Dach 2019 neu, Preis 480 T€', null)); await p.waitForTimeout(300);
  const mk = await p.evaluate(() => [...mmItems(state.note.pages[0]).nodes.values()].map((n) => n.tx).filter(Boolean));
  ok('Mindmap aus Text: neuer Ast mit Unterpunkten', ['Objekt Linden', 'Lage', 'Dach neu', '2019', '480 T€'].every((x) => mk.includes(x)), JSON.stringify(mk));
  await p.evaluate(() => { MMS.sel = null; E.requestDraw(); }); await p.waitForTimeout(300);
  await p.screenshot({ path: 'mindmap-handy-ki.png' });
  await p.evaluate(() => undo()); await p.evaluate(() => undo()); await p.waitForTimeout(100);
  // Querpfeil über einen dazwischenliegenden Knoten: läuft außen herum
  const lk = await p.evaluate(() => { const pg = state.note.pages[0], r = 'r' + pg.id; mmUpdate(pg, r, { l: 't' }); const a = mmAdd(pg, r, { sd: 1 }), m = mmAdd(pg, r, { sd: 1 }), z = mmAdd(pg, r, { sd: 1 });
    MMS.link = { pg, from: a.id }; mmFinishLink(pg, z.id); MMS.sel = null; E.ox = 0; E.z = E.fitZoom(); E.oy = 0; E.clamp(); E.requestDraw(); return { m: m.id, n: mmItems(pg).links.length }; });
  await p.waitForTimeout(300);
  const mr = await scr(p, lk.m);
  const crossed = await p.evaluate((mr) => { const c = document.querySelector('#stage canvas'), g = c.getContext('2d'), dpr = c.width / c.getBoundingClientRect().width;
    const d = g.getImageData(Math.round(mr.x * dpr) - 2, Math.round(mr.y0 * dpr) + 6, 4, Math.round((mr.y1 - mr.y0) * dpr) - 12).data; let grey = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x77) < 12 && Math.abs(d[i + 1] - 0x71) < 12 && Math.abs(d[i + 2] - 0x6a) < 12) grey++; return grey; }, mr);
  // Pfeil beschriften: antippen → Beschriftung
  const lmid = await p.evaluate(() => { const pg = state.note.pages[0], it = mmItems(pg).links[0], m = MMS.lp.get(pg).find((x) => x.it === it).pts; const [x, y] = E.toScreen(pg, m[24], m[25]); return { x, y }; });
  await ptr(p, 'touch', [[lmid.x, lmid.y]]); await p.waitForTimeout(200);
  ok('Pfeil antippen öffnet Beschriftung', await p.locator('.scrim h2:has-text("Pfeil")').count() === 1);
  await p.fill('.scrim input', 'hängt ab von'); await p.click('.scrim button:has-text("Fertig")'); await p.waitForTimeout(200);
  const lt = await p.evaluate(() => { const pg = state.note.pages[0], it = mmItems(pg).links[0]; return { tx: it.tx, enc: encodeItem(it), back: decodeItem(encodeItem(it)).tx }; });
  ok('Beschriftung gespeichert und kodiert', lt.tx === 'hängt ab von' && lt.back === 'hängt ab von', lt.enc);
  await p.screenshot({ path: 'mindmap-handy-pfeil.png' });
  // Aufgaben: Übersicht, zwei Knoten auf einmal an IMH Chat
  await p.evaluate(() => { const pg = state.note.pages[0], r = 'r' + pg.id, a = mmAdd(pg, r, { sd: -1 }); mmUpdate(pg, a.id, { tx: 'To-dos' }); ['Bank anrufen', 'Exposé schicken'].forEach((t) => { const k = mmAdd(pg, a.id); mmUpdate(pg, k.id, { tx: t }); }); MMS.sel = null; });
  await p.evaluate(() => mmTasksSheet(state.note.pages[0])); await p.waitForTimeout(400);
  const btn = await p.textContent('.mmtsheet .btn.primary');
  await p.screenshot({ path: 'mindmap-handy-aufgaben.png' });
  await p.click('.mmtsheet .btn.primary'); await p.waitForTimeout(500);
  const tk = await p.evaluate(() => [...mmItems(state.note.pages[0]).nodes.values()].filter((n) => n.task).map((n) => n.tx));
  ok('Aufgaben-Übersicht: To-dos vorausgewählt, gesammelt an IMH Chat', btn === '2 an IMH Chat' && tk.length === 2 && chat.filter((c) => c.aktion === 'anlegen').length === 2 && chat.find((c) => c.aktion === 'anlegen').notizen.includes('Mindmap: To-dos'), btn + ' ' + JSON.stringify(tk));
  await p.click('.mmtsheet label.mnrow input'); await p.waitForTimeout(100);
  ok('Aufgaben hervorheben', await p.evaluate(() => MMS.hlTasks));
  await p.click('.mmtsheet .btn:has-text("Schließen")');
  // Präsentieren
  await p.evaluate(() => mmShow(state.note.pages[0])); await p.waitForTimeout(400);
  const s1 = await p.textContent('.mmscnt'); await p.screenshot({ path: 'mindmap-handy-praesentation-1.png' });
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); const s2 = await p.textContent('.mmscnt');
  await p.screenshot({ path: 'mindmap-handy-praesentation-2.png' });
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Präsentieren: Übersicht + je Hauptast eine Folie', /^1 \/ \d+$/.test(s1) && s2.startsWith('2 /') && +s1.split('/ ')[1] === await p.evaluate(() => mmLayout(state.note.pages[0]).nodes.get('r' + state.note.pages[0].id).kids.length + 1) && await p.locator('.mmshow').count() === 0, s1 + ' → ' + s2);
  ok('Pfeil läuft nicht durch den mittleren Knoten', lk.n === 1 && crossed === 0, 'graue Pixel: ' + crossed);
  await p.click('.mmbar .mmb[aria-label=Mehr]'); await p.waitForTimeout(150); await p.click('.mmmore .mmb[aria-label="Neue Seite"]'); await p.waitForTimeout(400);
  const pgs = await p.evaluate(() => state.note.pages.map((x) => x.tpl));
  ok('„Neue Seite“ legt Notizseite unter der Mindmap an', pgs.length === 2 && pgs[0] === 'mindmap' && pgs[1] !== 'mindmap', JSON.stringify(pgs));
  await p.screenshot({ path: 'mindmap-handy-seite2.png' });
  ok('Mindmap-Leiste auf der Notizseite ausgeblendet', await p.locator('.mmbar').count() === 0);
  ok('keine Seitenfehler', !p.errs.length, p.errs.join(' | '));
  await b.close();
})();
