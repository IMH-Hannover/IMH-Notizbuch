// Schneller Start: Neue Notizen aus Drive müssen beim Öffnen sofort erscheinen (vor Hochladen, PDF-Kopien usw.), auch nach langer Pause.
// Jede Drive-Abfrage dauert hier 120 ms. Vergleich mit anderem Stand: ROOT=/pfad node run_sync_schnell.js
const { chromium } = require('playwright'); const { handle, GIS, files, mk, log } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = process.env.ROOT || path.resolve(__dirname, '..');
async function serve(route) {
  const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' }); const ext = path.extname(f); let body = fs.readFileSync(f);
  if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); t = t.slice(0, i) + 'Object.assign(window,{Sync,state,Drive,Store,Auth,kvGet,kvPut,saveFolder,updateNoteMeta});' + t.slice(i); body = t; }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' });
}
const ok = (n, c) => { console.log(c ? 'OK  ' : 'FEHLER', n); if (!c) process.exitCode = 1; };
const note = (id, title, folder = '', x = 0) => Buffer.from(JSON.stringify({ v: 3, id, title, folder, created: Date.now(), updated: Date.now(), pages: [{ id: 'p' + id, h: 1123, bg: null, items: ['T' + JSON.stringify({ x: 40, y: 60 + x, s: 20, txt: title })] }] }));
const add = (root, id, title, folder) => mk({ name: `notiz_${id}.json`, parents: [root], mimeType: 'application/json', appProperties: { noteId: id } }, note(id, title, folder));
const LAT = 120, slow = async (r) => { await new Promise((s) => setTimeout(s, LAT)); return handle(r); };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, serviceWorkers: 'block' });
  await ctx.route('http://localhost:8765/**', serve); await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', slow);
  await ctx.route('https://fonts.g*/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const root = mk({ name: 'IMH Notizbuch', mimeType: 'application/vnd.google-apps.folder', parents: ['root'] }).id;
  const errs = []; const start = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.goto('http://localhost:8765/'); return p; };
  const until = async (p, fn, arg, ms = 40000) => { const t = Date.now(); await p.waitForFunction(fn, arg, { timeout: ms, polling: 25 }); return Date.now() - t; };
  const idle = (p) => until(p, () => window.Sync && !Sync.running && Sync.last > 0 && Sync.idleOk);
  const card = ([id]) => !!document.querySelector(`#libscroll .card[data-id="${id}"]`);
  // 1. Erste Anmeldung mit 30 Notizen
  for (let i = 0; i < 30; i++) add(root, 'n' + i, 'Notiz ' + i);
  let p = await start(); await p.waitForTimeout(400); await p.click('.welcome .gbtn');
  const first = await until(p, () => document.querySelectorAll('#libscroll .card').length > 0), all = await until(p, () => document.querySelectorAll('#libscroll .card').length >= 30);
  console.log(`     Erstabgleich: erste Notiz nach ${first} ms, alle 30 nach ${first + all} ms`);
  ok('Erstabgleich vollständig', (await p.evaluate(() => state.notes.size)) === 30);
  await idle(p).catch(() => {}); await p.evaluate(() => Sync.run()); await idle(p);
  for (const age of [5, 26 * 60]) { // Minuten seit dem letzten Abgleich
    await p.evaluate(async (a) => { const s = await kvGet('syncst'); if (s) { s.at = Date.now() - a * 60000; await kvPut('syncst', s); } localStorage.setItem('imh:devcheck', String(Date.now() - a * 60000)); }, age);
    await p.close(); const ids = Array.from({ length: 6 }, (_, i) => `neu${age}_${i}`); for (const id of ids) add(root, id, 'Neu ' + id);
    p = await start(); await p.waitForFunction(() => window.Auth); 
    const t = await until(p, (ids) => ids.every((id) => document.querySelector(`#libscroll .card[data-id="${id}"]`)), ids);
    const run = await p.evaluate(() => Sync.running); console.log(`     Start nach ${age} Min. Pause: 6 neue Notizen sichtbar nach ${t} ms (Aufräumen läuft noch: ${run})`);
    ok(`Neues nach ${age} Min. Pause unter 1,2 s sichtbar`, t < 1200);
    await idle(p); 
  }
  // 2. Umbenannte Notiz und neuer Ordner von einem anderen Gerät
  const f0 = [...files.values()].find((f) => f.name === 'notiz_n3.json'); f0.content = note('n3', 'Umbenannt', 'ordX'); f0.version++; log.push(f0.id);
  const lib = [...files.values()].find((f) => f.name === '_bibliothek.json'), L = JSON.parse(lib.content); L.folders.push({ id: 'ordX', name: 'Vom Tablet', parent: '', color: 2, updated: Date.now() }); lib.content = Buffer.from(JSON.stringify(L)); lib.version++; log.push(lib.id);
  await p.evaluate(() => Sync.run(true)); await idle(p);
  ok('Änderung übernommen', await p.evaluate(() => state.notes.get('n3').title === 'Umbenannt' && state.notes.get('n3').folder === 'ordX')); ok('neuer Ordner da', await p.evaluate(() => state.folders.get('ordX')?.name === 'Vom Tablet'));
  // 3. Gelöschte Notiz verschwindet, Zwischen-Notizbüchern verschobene bleibt
  const f1 = [...files.values()].find((f) => f.name === 'notiz_n4.json'); f1.trashed = true; f1.version++; log.push(f1.id); await p.evaluate(() => Sync.run(true)); await idle(p);
  ok('in Drive Gelöschtes entfernt', await p.evaluate(() => !state.notes.has('n4')));
  const sp = mk({ name: 'IMH Notizbuch – Team', mimeType: 'application/vnd.google-apps.folder', parents: ['root'], appProperties: { imhSpace: '1', spaceName: 'Team' } }).id;
  await p.evaluate(() => Sync.run(true)); await idle(p); ok('geteiltes Notizbuch erscheint', await p.evaluate((s) => state.folders.has('S' + s), sp));
  const f2 = [...files.values()].find((f) => f.name === 'notiz_n5.json'); f2.trashed = true; f2.version++; log.push(f2.id); add(sp, 'n5', 'Jetzt im Team');
  await p.evaluate(() => Sync.run(true)); await idle(p); ok('verschobene Notiz sofort am neuen Ort', await p.evaluate((s) => state.notes.get('n5')?.folder === 'S' + s, sp));
  // 4. Ordnerliste nicht ladbar: darf in Drive nicht überschrieben werden
  L.folders.push({ id: 'ordY', name: 'Darf nicht verschwinden', parent: '', color: 2, updated: Date.now() }); const lib2 = [...files.values()].find((f) => f.name === '_bibliothek.json' && f.parents[0] === root); lib2.content = Buffer.from(JSON.stringify(L)); lib2.version++; log.push(lib2.id);
  let fail = true; await ctx.route(`https://www.googleapis.com/drive/v3/files/${lib2.id}?alt=media**`, (r) => (fail ? r.fulfill({ status: 500, body: 'x' }) : handle(r)));
  await p.evaluate(async () => { const m = [...state.notes.keys()][0]; await updateNoteMeta(m, { title: 'Lokal geändert' }); await Sync.run(); });
  ok('Ordnerliste bei Ladefehler unangetastet', lib2.content.toString().includes('ordY')); fail = false; await p.evaluate(() => Sync.run()); await idle(p);
  ok('danach Ordner übernommen', await p.evaluate(() => state.folders.has('ordY')));
  ok('keine Seitenfehler ' + JSON.stringify(errs), !errs.length); await b.close();
})().catch((e) => { console.log('FEHLER Abbruch', e.message.slice(0, 300)); process.exit(1); });
