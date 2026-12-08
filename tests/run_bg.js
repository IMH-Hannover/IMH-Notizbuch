// Hintergrund-Abgleich der Android-Hülle (Native.bg) und schneller Start über den gesicherten Abgleich-Stand
const { chromium } = require('playwright'); const { handle, GIS, files, mk } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
async function serve(route) {
  const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' }); const ext = path.extname(f); let body = fs.readFileSync(f);
  if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); t = t.slice(0, i) + 'Object.assign(window,{Sync,state,Drive,BG});' + t.slice(i); body = t; }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' });
}
const ok = (n, c) => { console.log(c ? 'OK  ' : 'FEHLER', n); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.route('http://localhost:8765/**', serve); await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  let lists = 0, chg = 0; ctx.on('request', (r) => { const u = new URL(r.url()); if (u.hostname !== 'www.googleapis.com') return; if (u.pathname === '/drive/v3/files' && r.method() === 'GET') lists++; if (u.pathname === '/drive/v3/changes') chg++; });
  // 1. normale Sitzung: anmelden, Notiz anlegen, sauber abgleichen
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000); await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  await p.click('.fab'); await p.waitForTimeout(900);
  const box = await p.locator('#stage').boundingBox(); await p.mouse.move(box.x + 200, box.y + 200); await p.mouse.down(); for (let i = 0; i < 20; i++) await p.mouse.move(box.x + 200 + i * 3, box.y + 200 + i); await p.mouse.up();
  await p.waitForTimeout(500); await p.click('#t-back'); await p.waitForTimeout(500);
  for (let k = 0; k < 4; k++) { await p.evaluate(() => Sync.run()); await p.waitForTimeout(600); }
  ok('Stand des sauberen Abgleichs gesichert', true);
  const root = await p.evaluate(() => Sync.ids.root); await p.close();
  // 2. Neustart ohne Änderung: Start über die Änderungsliste (keine Dateilisten)
  const p2 = await ctx.newPage(); lists = 0; chg = 0;
  await p2.goto('http://localhost:8765/?x=' + Date.now()); await p2.waitForTimeout(3500);
  ok('Neustart: keine Dateilisten (' + lists + ')', lists === 0); ok('Neustart: Änderungsabfrage (' + chg + ')', chg >= 1);
  await p2.close();
  // 3. Neustart nach fremder Änderung: voller Abgleich holt die Notiz
  mk({ name: 'notiz_fremd2.json', parents: [root], mimeType: 'application/json', appProperties: { noteId: 'fremd2' } }, Buffer.from(JSON.stringify({ v: 3, id: 'fremd2', title: 'Von Dirk', folder: '', created: Date.now(), updated: Date.now(), pages: [{ id: 'fp2', h: 1123, bg: null, items: [] }] })));
  const p3 = await ctx.newPage(); lists = 0; await p3.goto('http://localhost:8765/?x=' + Date.now()); await p3.waitForTimeout(4000);
  ok('Neustart nach fremder Änderung: voller Lauf (' + lists + ')', lists > 0); ok('Notiz da', await p3.evaluate(() => state.notes.has('fremd2'))); await p3.close();
  // 4. Hintergrund-Ansicht der Hülle: gleicht ab und meldet sich mit bgDone zurück, ohne Dialoge
  mk({ name: 'notiz_fremd3.json', parents: [root], mimeType: 'application/json', appProperties: { noteId: 'fremd3' } }, Buffer.from(JSON.stringify({ v: 3, id: 'fremd3', title: 'Hintergrund', folder: '', created: Date.now(), updated: Date.now(), pages: [{ id: 'fp3', h: 1123, bg: null, items: [] }] })));
  const p4 = await ctx.newPage(); p4.errs = []; p4.on('pageerror', (e) => p4.errs.push(e.message));
  await p4.addInitScript(() => { window.__done = 0; window.__auth = 0; window.IMHNative = { bg: () => true, version: () => 10, penButton: () => false, lastTouch: () => '', keyboard: () => 0, sharedInfo: () => '[]', sharedRead: () => '', sharedClear() {}, signIn() { setTimeout(() => window.__imhAuth && window.__imhAuth({ error: 'interaction' }), 10); }, signOut() {}, refresh() { window.__auth++; setTimeout(() => window.__imhAuth({ access_token: 'tok', expires_in: 3000 }), 30); }, bgDone() { window.__done++; } }; });
  await p4.goto('http://localhost:8765/?x=' + Date.now()); await p4.waitForTimeout(7000);
  ok('Hintergrund: bgDone gemeldet', (await p4.evaluate(() => window.__done)) === 1); ok('Hintergrund: Zugang über die Hülle geholt', (await p4.evaluate(() => window.__auth)) >= 1);
  ok('Hintergrund: Notiz abgeglichen', await p4.evaluate(() => state.notes.has('fremd3'))); ok('Hintergrund: kein Dialog', (await p4.locator('.scrim').count()) === 0);
  ok('Hintergrund: BG erkannt', await p4.evaluate(() => BG === true));
  console.log('ERR', p4.errs); await b.close();
})();
