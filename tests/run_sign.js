// Aufträge vom Claude-Connector: Notiz als PDF an IMH Chat senden, PDF aus Drive als Notiz importieren. Aufruf aus einem Arbeitsordner außerhalb des Repos.
const { chromium } = require('playwright'); const { handle, GIS, files } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EXPOSE = 'Object.assign(window,{state,Store,Sync,Drive,Sign,createNote,notePdfFile,openNote,kvGet});';
async function serve(route) {
  const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  const ext = path.extname(f); let body = fs.readFileSync(f);
  if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); body = t.slice(0, i) + EXPOSE + t.slice(i); }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }[ext] || 'application/octet-stream' });
}
const ok = (name, cond, extra = '') => console.log((cond ? 'OK   ' : 'FEHL ') + name + (extra ? ' – ' + extra : ''));
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  // erfundener Beleg: Muster-PDF in „Eigenbelege/Zu unterschreiben“, Ordner-IDs als Einstellung
  const setup = await p.evaluate(async () => {
    const eb = await Drive.folder('Eigenbelege', 'root'), open = await Drive.folder('Zu unterschreiben', eb), done = await Drive.folder('Unterschrieben', eb);
    const n = await createNote('Muster'); await new Promise((r) => setTimeout(r, 600));
    const pf = await notePdfFile(state.note?.id || n?.id, () => {});
    const f = await Drive.create({ name: 'Eigenbeleg_B-4711.pdf', mimeType: 'application/pdf', parents: [open] }, pf.blob, 'application/pdf');
    await Drive.create({ name: 'Eigenbeleg_B-0001.pdf', mimeType: 'application/pdf', parents: [open] }, pf.blob, 'application/pdf');
    await Drive.create({ name: 'Eigenbeleg_B-0001_unterschrieben.pdf', mimeType: 'application/pdf', parents: [done] }, pf.blob, 'application/pdf'); // schon erledigt
    localStorage.setItem('imh:sign', JSON.stringify({ open, done }));
    state.view = 'lib'; state.note = null; location.hash = '';
    return { open, done, id: f.id };
  });
  await p.reload(); await p.waitForTimeout(800); await p.click('.welcome .gbtn').catch(() => {}); await p.waitForTimeout(5000);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  await p.evaluate(() => Sign.refresh()); await p.waitForTimeout(800);
  const items = await p.evaluate(() => Sign.items.map((i) => i.beleg));
  ok('Liste: nur offener Beleg (erledigter ausgeblendet)', items.length === 1 && items[0] === 'B-4711', JSON.stringify(items));
  ok('Seitenleiste mit Zähler', await p.evaluate(() => [...document.querySelectorAll('.srow')].some((r) => /Zu unterschreiben/.test(r.textContent) && /1/.test(r.querySelector('.cnt').textContent))));
  await p.evaluate(() => { document.querySelectorAll('.srow').forEach((r) => /Zu unterschreiben/.test(r.textContent) && r.click()); }); await p.waitForTimeout(500);
  await p.screenshot({ path: 'sign_liste.png' });
  await p.evaluate(() => Sign.open(Sign.items[0])); await p.waitForTimeout(3000);
  ok('PDF als Notiz geöffnet (Hintergrund, Quelle)', await p.evaluate(() => state.view === 'edit' && state.note.src.startsWith('sign:') && !!state.note.pages[0].bg));
  ok('Schaltfläche „Unterschreiben & ablegen“ da', await p.locator('#signbar button').count() === 1);
  await p.evaluate(() => Sign.finish()); await p.waitForTimeout(800);
  ok('Ohne Unterschrift wird nicht abgelegt', ![...files.values()].some((f) => /_unterschrieben/.test(f.name) && /4711/.test(f.name)));
  await p.evaluate(() => { const n = state.note; n.pages[0].items.push({ t: 0, c: '#1b1f24', w: 2.6, pt: 0, ds: 0, p: [100, 500, 1, 140, 470, 1, 190, 520, 1, 240, 480, 1] }); n.ver++; });
  await p.evaluate(() => Sign.finish()); await p.waitForTimeout(9000);
  await p.screenshot({ path: 'sign_siegel.png' });
  const out = [...files.values()].find((f) => f.name === 'Eigenbeleg_B-4711_unterschrieben.pdf');
  const dn = await p.evaluate((d) => d, setup.done);
  ok('Versiegeltes PDF im Ordner „Unterschrieben“ unter dem Vertragsnamen', !!out && out.parents.includes(setup.done) && out.content.slice(0, 5).toString() === '%PDF-', out && out.name);
  ok('Original bleibt in „Zu unterschreiben“', [...files.values()].some((f) => f.id === setup.id && !f.trashed));
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  await p.evaluate(() => { state.view = 'lib'; state.note = null; location.hash = ''; }); 
  await p.evaluate(() => Sign.refresh()); await p.waitForTimeout(800);
  ok('Als erledigt ausgeblendet', await p.evaluate(() => Sign.items.length === 0));
  ok('keine Seitenfehler', !p.errs.length, p.errs.join(' | '));
  await b.close();
})();
