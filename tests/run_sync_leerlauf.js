// Leerlauf-Abgleich über die Drive-Änderungsliste: eine Abfrage statt Voll-Abgleich; fremde Änderungen lösen den vollen Lauf aus
const { chromium } = require('playwright'); const { handle, GIS, files, mk, calls } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
async function serve(route) {
  const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' }); const ext = path.extname(f); let body = fs.readFileSync(f);
  if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); t = t.slice(0, i) + 'Object.assign(window,{Sync,state,Drive});' + t.slice(i); body = t; }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' });
}
const ok = (n, c) => { console.log(c ? 'OK  ' : 'FEHLER', n); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.route('http://localhost:8765/**', serve); await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  let lists = 0, chg = 0; ctx.on('request', (r) => { const u = new URL(r.url()); if (u.hostname !== 'www.googleapis.com') return; if (u.pathname === '/drive/v3/files' && r.method() === 'GET') lists++; if (u.pathname === '/drive/v3/changes') chg++; });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000); await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  await p.click('.fab'); await p.waitForTimeout(900);
  const box = await p.locator('#stage').boundingBox(); await p.mouse.move(box.x + 200, box.y + 200); await p.mouse.down(); for (let i = 0; i < 20; i++) await p.mouse.move(box.x + 200 + i * 3, box.y + 200 + i); await p.mouse.up();
  await p.waitForTimeout(500); await p.click('#t-back'); await p.waitForTimeout(500);
  for (let k = 0; k < 4; k++) { await p.evaluate(() => Sync.run()); await p.waitForTimeout(600); } // bis alles hochgeladen und aufgeräumt ist
  ok('voller Lauf endet sauber (idleOk)', await p.evaluate(() => Sync.idleOk && !!Sync.chgTok && Sync.pending() === 0));
  // 1. Leerlauf: keine Dateilisten, genau eine Änderungsabfrage
  lists = 0; chg = 0; await p.evaluate(() => Sync.run(true)); await p.waitForTimeout(400);
  ok('Leerlauf: keine Dateilisten (' + lists + ')', lists === 0); ok('Leerlauf: eine Änderungsabfrage (' + chg + ')', chg === 1);
  // 2. Fremde Notiz im Notizbuch-Ordner → voller Lauf, Notiz erscheint
  const root = await p.evaluate(() => Sync.ids.root);
  mk({ name: 'notiz_fremd1.json', parents: [root], mimeType: 'application/json', appProperties: { noteId: 'fremd1' } }, Buffer.from(JSON.stringify({ v: 3, id: 'fremd1', title: 'Von Dirk', folder: '', created: Date.now(), updated: Date.now(), pages: [{ id: 'fp1', h: 1123, bg: null, items: [] }] })));
  lists = 0; await p.evaluate(() => Sync.run(true)); await p.waitForTimeout(1500);
  ok('fremde Änderung löst vollen Lauf aus (' + lists + ' Listen)', lists > 0); ok('fremde Notiz ist da', await p.evaluate(() => state.notes.has('fremd1')));
  // 3. Danach wieder Leerlauf (eigene Schreibvorgänge zählen nicht)
  for (let k = 0; k < 2; k++) { await p.evaluate(() => Sync.run()); await p.waitForTimeout(600); }
  lists = 0; await p.evaluate(() => Sync.run(true)); await p.waitForTimeout(400); ok('wieder Leerlauf (' + lists + ' Listen)', lists === 0);
  // 4. Unbeteiligte Datei (z. B. Vorschau-Ordner, Geräteliste) löst nichts aus
  mk({ name: '_geraete.json', parents: [root], mimeType: 'application/json' }, Buffer.from('{}')); mk({ name: 'x.jpg', parents: ['irgendwo'], mimeType: 'image/jpeg' }, Buffer.from('x'));
  lists = 0; await p.evaluate(() => Sync.run(true)); await p.waitForTimeout(400); ok('Geräteliste/fremder Ordner ignoriert (' + lists + ' Listen)', lists === 0);
  // 5. Lokale Änderung (dirty) → voller Lauf
  await p.evaluate(() => { const m = [...state.notes.values()][0]; m.dirty = true; }); lists = 0; await p.evaluate(() => Sync.run(true)); await p.waitForTimeout(800); ok('lokal Ungesichertes → voller Lauf (' + lists + ' Listen)', lists > 0);
  // 6. nach 10 Minuten Pflichtlauf
  for (let k = 0; k < 2; k++) { await p.evaluate(() => Sync.run()); await p.waitForTimeout(600); }
  await p.evaluate(() => { Sync.fullAt -= 11 * 60000; }); lists = 0; await p.evaluate(() => Sync.run(true)); await p.waitForTimeout(800); ok('Pflichtlauf nach 10 Min (' + lists + ' Listen)', lists > 0);
  console.log('ERR', p.errs); await b.close();
})();
