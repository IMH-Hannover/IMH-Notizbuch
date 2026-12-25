const { chromium } = require('playwright'); const { handle, GIS, files } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = require('path').resolve(__dirname, '..');
const pd = [];
const calls = { vision: 0, gen: [], hdr: new Set(), list: 0 };
async function serve(route) { const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' }); const ext = path.extname(f); let body = fs.readFileSync(f); if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); t = t.slice(0, i) + 'Object.assign(window,{Rec,state,openAudioList,Transcribe,Cloud,selectItems,E,markDirtyAll});' + t.slice(i); body = t; } route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' }); }
async function vision(route) { const r = route.request(); calls.vision++; calls.hdr.add(r.headers()['x-goog-user-project']); route.fulfill({ contentType: 'application/json', body: JSON.stringify({ responses: [{ fullTextAnnotation: { text: 'Termin Wiesingstraße\nBank anrufen' } }] }) }); }
async function vertex(route) {
  const r = route.request(), u = new URL(r.url()); calls.hdr.add(r.headers()['x-goog-user-project']);
  if (r.method() === 'GET') { calls.list++; return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ publisherModels: [{ name: 'publishers/google/models/gemini-2.5-flash' }, { name: 'publishers/google/models/gemini-2.5-flash-lite' }] }) }); }
  if (u.hostname.startsWith('europe-west3')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"message":"not found"}}' });
  const b = JSON.parse(r.postData()); const parts = b.contents[0].parts; calls.gen.push({ host: u.hostname, path: u.pathname, inline: parts.some((p) => p.inlineData), size: (parts.find((p) => p.inlineData)?.inlineData.data || '').length });
  let txt;
  if (parts.some((p) => p.inlineData)) txt = JSON.stringify({ segmente: [{ s: 0.5, sp: 'Sprecher 1', t: 'Guten Tag, wir sprechen über die Finanzierung Wiesingstraße.' }, { s: 3, sp: 'Sprecher 2', t: 'Die Bank braucht noch den Grundbuchauszug bis Freitag.' }] });
  else if (/Antworte nur mit OK/.test(parts[0].text)) txt = 'OK';
  else txt = JSON.stringify({ titel: 'Finanzierung Wiesingstraße', kurz: 'Besprechung zur Finanzierung.', punkte: ['Grundbuchauszug fehlt'], todos: [{ was: 'Grundbuchauszug an Bank schicken', wer: 'Jan', bis: 'Freitag' }], entscheidungen: [], offen: [] });
  route.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: txt }] } }] }) });
}
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, permissions: ['microphone', 'clipboard-read', 'clipboard-write'] });
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  await ctx.route('https://vision.googleapis.com/**', vision);
  await ctx.route(/pipedrive\.com/, (r) => { const u = new URL(r.request().url()); pd.push({ path: u.pathname, body: r.request().postData() });
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: u.pathname.endsWith('/users/me') ? { name: 'Test' } : { id: 1 } }) }); }); await ctx.route(/aiplatform\.googleapis\.com/, vertex);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(7000);
  console.log('Angebot erscheint:', await p.locator('.scrim h2:has-text("Handschrift")').count());
  await p.click('.scrim button:has-text("Einschalten")'); await p.waitForTimeout(800);
  console.log('Status:', await p.textContent('.scrim .phint')); await p.click('.scrim button:has-text("Schließen")');

  await p.click('.fab'); await p.waitForTimeout(900);
  // 1. getippter Text kopieren
  await p.evaluate(() => { const pg = state.note.pages[0]; const it = { t: 2, x: 100, y: 100, w: 400, z: 22, c: '#000', txt: 'Termin mit Herrn Meier, Wiesingstraße 5', hw: false }; pg.items.push(it); selectItems(pg, [it]); });
  await p.click('#selbar button:has-text("Kopieren")'); await p.waitForTimeout(400);
  console.log('Zwischenablage (Text):', await p.evaluate(() => navigator.clipboard.readText()), '| Toast:', await p.textContent('#toast'));
  // 2. Handschrift kopieren
  const box = await p.locator('#stage').boundingBox();
  for (let k = 0; k < 2; k++) { await p.mouse.move(box.x + 200 + k * 60, box.y + 400); await p.mouse.down(); for (let i = 0; i < 20; i++) await p.mouse.move(box.x + 200 + k * 60 + i * 2, box.y + 400 + Math.sin(i / 2) * 15); await p.mouse.up(); }
  await p.evaluate(() => { const pg = state.note.pages[0]; selectItems(pg, pg.items.filter((i) => i.t === 0)); });
  await p.click('#selbar button:has-text("Kopieren")'); await p.waitForTimeout(1500);
  console.log('Zwischenablage (Handschrift):', JSON.stringify(await p.evaluate(() => navigator.clipboard.readText())), '| Toast:', await p.textContent('#toast'));
  // 3. Kontextmenü im Schreibfeld erlaubt, sonst auf der Fläche nicht
  console.log('Kontextmenü Schreibfeld blockiert:', await p.evaluate(() => { const d = document.createElement('div'); d.className = 'textedit'; document.querySelector('#stage').append(d); const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); d.dispatchEvent(e); d.remove(); return e.defaultPrevented; }),
    '| Fläche blockiert:', await p.evaluate(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('#stage').dispatchEvent(e); return e.defaultPrevented; }));
  // 4. Deal verknüpft → Abschrift → automatisch an Pipedrive
  await p.evaluate(() => { localStorage.setItem('imh:pd', 'TESTKEY'); localStorage.setItem('imh:dealziel', 'pd'); state.note.pd = [{ id: 4711, title: 'Wiesingstraße', org: '' }]; markDirtyAll(); });
  await p.evaluate(() => Rec.start()); await p.waitForTimeout(7000); await p.evaluate(() => Rec.stop()); await p.waitForTimeout(7000);
  const notes = pd.filter((x) => x.path.endsWith('/notes'));
  console.log('Pipedrive-Notizen:', notes.length, notes[0] && JSON.parse(notes[0].body).deal_id, notes[0] && JSON.parse(notes[0].body).content.slice(0, 260));
  console.log('tr.pd:', await p.evaluate(() => JSON.stringify(state.note.au[0].tr.pd)));
  await p.evaluate(() => openAudioList()); await p.waitForTimeout(400);
  await p.click('.aulist button:has-text("Abschrift")'); await p.waitForTimeout(400);
  console.log('Knopf:', await p.locator('.trsheet button:has-text("Pipedrive")').textContent());
  // zweiter Deal → Knopf sendet nur an den neuen
  await p.evaluate(() => { document.querySelectorAll('.scrim').forEach((x) => x.remove()); state.note.pd.push({ id: 99, title: 'Zweiter' }); openAudioList(); }); await p.waitForTimeout(300);
  await p.click('.aulist button:has-text("Abschrift")'); await p.waitForTimeout(300);
  await p.click('.trsheet button:has-text("→ Pipedrive")'); await p.waitForTimeout(600);
  console.log('Nach Knopf:', pd.filter((x) => x.path.endsWith('/notes')).map((x) => JSON.parse(x.body).deal_id), await p.locator('.trsheet button:has-text("Pipedrive")').textContent());
  console.log('Seitenfehler:', p.errs);
  await b.close();
})();
