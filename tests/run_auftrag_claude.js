// Aufträge vom Claude-Connector: Notiz als PDF an IMH Chat senden, PDF aus Drive als Notiz importieren. Aufruf aus einem Arbeitsordner außerhalb des Repos.
const { chromium } = require('playwright'); const { handle, GIS, files } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EXPOSE = 'Object.assign(window,{state,Store,Sync,Drive,Auftrag,createNote,notePdfFile,blobB64});';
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
  const sent = [];
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  await ctx.route('https://imh-chat.web.app/notizbuch', (r) => { const q = JSON.parse(r.request().postData()); if (q.aktion === 'senden') sent.push(q); r.fulfill({ contentType: 'application/json', body: JSON.stringify(q.aktion === 'senden' ? { ok: true, chat: 'Team Bau', chatId: q.chat } : {}) }); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  // Notiz anlegen, PDF davon als „Mail-Anhang“ in Drive legen
  const r = await p.evaluate(async () => {
    const ids = await Sync.ensureFolders();
    const n = await createNote('Besprechung Dach'); await new Promise((res) => setTimeout(res, 600));
    const id = state.note?.id || n?.id; const pf = await notePdfFile(id, () => {});
    const att = await Drive.create({ name: 'Angebot.pdf', mimeType: 'application/pdf', parents: ['root'] }, pf.blob, 'application/pdf');
    const job = { titel: 'Über Claude', min: 4, pdfSenden: [{ notiz: id, titel: 'Besprechung Dach', chat: 'c1', text: 'Zur Info' }], importe: [{ datei: att.id, titel: 'Angebot Dach', pfad: ['Kunden', 'Müller'], name: 'Angebot.pdf', ts: Date.now() }] };
    await Drive.create({ name: '_auftrag_claude_1_test.json', mimeType: 'application/json', parents: [ids.root] }, new Blob([JSON.stringify(job)]), 'application/json');
    return { id, att: att.id, size: pf.blob.size };
  });
  await p.evaluate(() => { location.hash = ''; }); await p.waitForTimeout(300);
  await p.evaluate(() => Auftrag.check()); await p.waitForTimeout(3000);
  ok('PDF an IMH Chat gesendet', sent.length === 1 && sent[0].chat === 'c1' && sent[0].text === 'Zur Info' && sent[0].name === 'Besprechung Dach.pdf' && sent[0].base64.startsWith('JVBER'), JSON.stringify(sent.map((s) => ({ ...s, base64: s.base64.slice(0, 8) }))));
  const imp = await p.evaluate(async (att) => { const all = await Store.all('notes'), n = all.find((x) => x && x.src === att); return n ? { title: n.title, pages: n.pages.length, bg: !!n.pages[0].bg, folder: [...state.folders.values()].find((f) => f.id === n.folder)?.name } : null; }, r.att);
  ok('PDF aus Drive als Notiz importiert (Ordner Kunden/Müller, Seiten mit Hintergrund)', imp && imp.title === 'Angebot Dach' && imp.pages >= 1 && imp.bg && imp.folder === 'Müller', JSON.stringify(imp));
  const job = [...files.values()].find((f) => f.name.startsWith('_auftrag_claude_1_test'));
  ok('Auftrag als erledigt markiert', job && job.appProperties.st === 'fertig' && /erledigt/.test(job.name), JSON.stringify(job && { n: job.name, ap: job.appProperties }));
  await p.evaluate(() => Auftrag.check()); await p.waitForTimeout(1500);
  ok('Kein zweites Senden', sent.length === 1);
  ok('keine Seitenfehler', !p.errs.length, p.errs.join(' | '));
  await b.close();
})();
