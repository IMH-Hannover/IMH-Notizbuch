// Mindmap-Seitentyp: Stift (Tablet) und Maus/Tastatur (PC). Aufruf aus einem Arbeitsordner außerhalb des Repos.
const { chromium } = require('playwright'); const { handle, GIS } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EXPOSE = 'Object.assign(window,{state,MMS,mmFinishLink,mmLayout,mmItems,mmItem,mmRect,mmAdd,mmUpdate,encodeItem,decodeItem,merge3,createNote,formPages,E,undo,fullText,Ocr,paintPage,mmOutline,Cloud,metaOf});';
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
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  await p.evaluate(() => document.querySelector('.newfab').click()); await p.waitForTimeout(300);
  await p.click('.scrim .pickgrid button:has-text("Mindmap")'); await p.waitForTimeout(1200);
  const RID = await p.evaluate(() => 'r' + state.note.pages[0].id);
  ok('Leiste ohne Auswahl kompakt', await p.locator('.mmbar .mmb').count() === 3);
  let R = await scr(p, RID);
  await ptr(p, 'touch', [[R.x, R.y]]); await p.waitForTimeout(150);
  const box = await p.evaluate(() => { const i = document.querySelector('.mmtext'); return i && { ...i.getBoundingClientRect().toJSON(), f: document.activeElement === i }; });
  ok('Finger-Tipp öffnet Eingabe direkt auf der Blase', box && box.f && Math.abs(box.x + box.width / 2 - R.X) < 4 && Math.abs(box.y + box.height / 2 - R.Y) < 4, JSON.stringify(box));
  await p.keyboard.type('Projekt Nord'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  ok('Enter = fertig, Text in der Blase', await p.evaluate((id) => mmItem(state.note.pages[0], id).tx, RID) === 'Projekt Nord' && await p.locator('.mmtext').count() === 0);
  ok('Leiste bei Auswahl: Text, Farbe, Aufgabe, Löschen, Mehr', (await p.locator('.mmbar .mmb small').allTextContents()).join(',') === 'Text,Farbe,Aufgabe,Löschen,Mehr');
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
  await ptr(p, 'touch', [[C.x, C.y], [C.x + 5, C.y + 20], [C.x + 10, C.y + 60], [C.x + 10, C.y + 120]]); await p.waitForTimeout(150);
  const C2 = await scr(p, c1), R2 = await scr(p, RID), dy = (C2.y - R2.y) - (C.y - R0.y);
  ok('Finger zieht Knoten frei (Anordnung Frei)', Math.abs(dy - 120) < 8, Math.round(dy) + ' px');
  await p.screenshot({ path: 'mindmap-handy-frei.png' });
  // Weit nach unten wischen: keine neue Seite
  await ptr(p, 'touch', [[200, 700], [200, 500], [200, 300], [200, 100], [200, 20]]); await p.waitForTimeout(100);
  await ptr(p, 'touch', [[200, 700], [200, 500], [200, 300], [200, 100], [200, 20]]); await p.waitForTimeout(500);
  ok('Hochschieben legt keine zweite Seite an', await p.evaluate(() => state.note.pages.length) === 1);
  // Querpfeil über einen dazwischenliegenden Knoten: läuft außen herum
  const lk = await p.evaluate(() => { const pg = state.note.pages[0], r = 'r' + pg.id; mmUpdate(pg, r, { l: 't' }); const a = mmAdd(pg, r, { sd: 1 }), m = mmAdd(pg, r, { sd: 1 }), z = mmAdd(pg, r, { sd: 1 });
    MMS.link = { pg, from: a.id }; mmFinishLink(pg, z.id); MMS.sel = null; E.ox = 0; E.z = E.fitZoom(); E.oy = 0; E.clamp(); E.requestDraw(); return { m: m.id, n: mmItems(pg).links.length }; });
  await p.waitForTimeout(300);
  const mr = await scr(p, lk.m);
  const crossed = await p.evaluate((mr) => { const c = document.querySelector('#stage canvas'), g = c.getContext('2d'), dpr = c.width / c.getBoundingClientRect().width;
    const d = g.getImageData(Math.round(mr.x * dpr) - 2, Math.round(mr.y0 * dpr) + 6, 4, Math.round((mr.y1 - mr.y0) * dpr) - 12).data; let grey = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x77) < 12 && Math.abs(d[i + 1] - 0x71) < 12 && Math.abs(d[i + 2] - 0x6a) < 12) grey++; return grey; }, mr);
  await p.screenshot({ path: 'mindmap-handy-pfeil.png' });
  ok('Pfeil läuft nicht durch den mittleren Knoten', lk.n === 1 && crossed === 0, 'graue Pixel: ' + crossed);
  await p.click('.mmbar .mmb[aria-label="Neue Seite"]'); await p.waitForTimeout(400);
  const pgs = await p.evaluate(() => state.note.pages.map((x) => x.tpl));
  ok('„Neue Seite“ legt Notizseite unter der Mindmap an', pgs.length === 2 && pgs[0] === 'mindmap' && pgs[1] !== 'mindmap', JSON.stringify(pgs));
  await p.screenshot({ path: 'mindmap-handy-seite2.png' });
  ok('Mindmap-Leiste auf der Notizseite ausgeblendet', await p.locator('.mmbar').count() === 0);
  ok('keine Seitenfehler', !p.errs.length, p.errs.join(' | '));
  await b.close();
})();
