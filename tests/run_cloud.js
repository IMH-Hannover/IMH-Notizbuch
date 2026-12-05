const { chromium } = require('playwright'); const { handle, GIS, files } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = require('path').resolve(__dirname, '..');
const calls = { vision: 0, gen: [], hdr: new Set(), list: 0 };
async function serve(route) { const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' }); const ext = path.extname(f); let body = fs.readFileSync(f); if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); t = t.slice(0, i) + 'Object.assign(window,{Rec,Ocr,state,openAudioList,splitWebm,Store,LS,Transcribe,Cloud});' + t.slice(i); body = t; } route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' }); }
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
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, permissions: ['microphone'] });
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  await ctx.route('https://vision.googleapis.com/**', vision); await ctx.route(/aiplatform\.googleapis\.com/, vertex);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(7000);
  console.log('Angebot erscheint:', await p.locator('.scrim h2:has-text("Handschrift")').count());
  await p.click('.scrim button:has-text("Einschalten")'); await p.waitForTimeout(800);
  console.log('Status:', await p.textContent('.scrim .phint')); await p.click('.scrim button:has-text("Schließen")');
  // Notiz mit Handschrift
  await p.click('.fab'); await p.waitForTimeout(900);
  const box = await p.locator('#stage').boundingBox();
  for (let k = 0; k < 3; k++) { await p.mouse.move(box.x + 200 + k * 60, box.y + 200); await p.mouse.down(); for (let i = 0; i < 20; i++) await p.mouse.move(box.x + 200 + k * 60 + i * 2, box.y + 200 + Math.sin(i / 2) * 15); await p.mouse.up(); }
  await p.waitForTimeout(500);
  // Aufnahme 7 s
  await p.evaluate(() => Rec.start()); await p.waitForTimeout(7000); await p.evaluate(() => Rec.stop()); await p.waitForTimeout(6000);
  console.log('Toast:', await p.textContent('#toast').catch(() => '-'));
  await p.evaluate(() => openAudioList()); await p.waitForTimeout(400);
  console.log('Liste:', await p.textContent('.aulist .aurow'));
  await p.click('.aulist button:has-text("Abschrift")'); await p.waitForTimeout(400);
  console.log('Abschrift-Ansicht:', (await p.textContent('.trsheet')).slice(0, 400));
  await p.screenshot({ path: 'cloud_tr.png' });
  await p.click('.trline >> nth=1'); await p.waitForTimeout(800); console.log('Wiedergabe bei:', await p.textContent('#pl-t').catch(() => '-'));
  await p.evaluate(() => openAudioList()); await p.click('.aulist button:has-text("Abschrift")'); await p.click('.trsheet button:has-text("als Seite einfügen")'); await p.waitForTimeout(800);
  console.log('Seiten:', await p.evaluate(() => state.note.pages.length), 'Text:', await p.evaluate(() => state.note.pages.at(-1).items.find((i) => i.t === 2)?.txt.slice(0, 120)));
  // Notiz schließen → OCR im Hintergrund
  await p.click('#t-back'); await p.waitForTimeout(3000); await p.evaluate(() => Ocr.run()); await p.waitForTimeout(3000);
  console.log('Vision-Aufrufe:', calls.vision, 'OCR-Map:', JSON.stringify(await p.evaluate(() => Ocr.map)).slice(0, 200));
  console.log('Suchtext enthält:', await p.evaluate(() => [...state.notes.values()].map((m) => m.ft).join(' | ').slice(0, 400)));
  // Lasso → In Text
  // splitWebm prüfen
  const sp = await p.evaluate(async () => { const n = state.notes.values().next().value; const r = await Store.get('notes', n.id); const a = r.au[0]; const blob = await LS.getBlob(a.id); const parts = splitWebm(await blob.arrayBuffer(), 20000); const ac = new AudioContext(); const out = []; for (const x of parts) { try { const d = await ac.decodeAudioData(await x.blob.arrayBuffer()); out.push([x.off, Math.round(d.duration * 10) / 10, x.blob.size]); } catch (e) { out.push([x.off, 'ERR ' + e.message]); } } return { size: blob.size, mime: blob.type, out, tr: !!a.tr }; });
  console.log('Split:', JSON.stringify(sp));
  console.log('Gen-Aufrufe:', JSON.stringify(calls.gen), 'Header:', [...calls.hdr], 'list', calls.list);
  console.log('Drive-Notiz enthält tr:', [...files.values()].filter((f) => f.name.startsWith('notiz_')).some((f) => f.content.toString().includes('Grundbuchauszug')));
  console.log('ERR', p.errs); await b.close();
})();
