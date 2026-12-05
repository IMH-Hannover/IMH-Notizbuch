const { chromium } = require('playwright'); const { handle, GIS, files } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = require('path').resolve(__dirname, '..');
const chat = { req: [], done: {} };
const calls = { vision: 0, gen: [], hdr: new Set(), list: 0 };
async function serve(route) { const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' }); const ext = path.extname(f); let body = fs.readFileSync(f); if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); t = t.slice(0, i) + 'Object.assign(window,{Rec,Ocr,state,openAudioList,Transcribe,Cloud,openTaskDialog,openTaskInfo,refreshTaskChips,ChatTasks,parseDue});' + t.slice(i); body = t; } route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' }); }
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
  await ctx.route('https://vision.googleapis.com/**', vision);
  await ctx.route('https://imh-chat.web.app/notizbuch', (r) => { const b = JSON.parse(r.request().postData()); chat.req.push({ auth: !!r.request().headers().authorization, ...b });
    if (b.aktion === 'start') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ich: 'u1', listen: [{ id: 'p_u1', name: 'To-Do Ich', art: 'persoenlich', meine_persoenliche: true }, { id: 'team', name: 'Team Finanzierung', art: 'team' }], personen: [{ name: 'Ich Selbst', email: 'me@imh-hannover.de', ich: true }, { name: 'Jan Jansen', email: 'jan@imh-hannover.de' }, { name: 'Anna Alt', email: 'anna@imh-hannover.de' }] }) });
    if (b.aktion === 'anlegen') { const id = 'A' + chat.req.length; chat.done[id] = false; return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ angelegt: true, id, zustaendig: b.zustaendig === 'jan@imh-hannover.de' ? 'Jan Jansen' : 'Ich Selbst (ich)', link: 'https://imh-chat.web.app/#aufgabe-' + id }) }); }
    if (b.aktion === 'erledigt') { chat.done[b.id] = b.erledigt; return r.fulfill({ contentType: 'application/json', body: '{"geaendert":true}' }); }
    if (b.aktion === 'status') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ aufgaben: Object.fromEntries(b.ids.map((id) => [id, id in chat.done ? { erledigt: chat.done[id], status: chat.done[id] ? 'erledigt' : 'offen', frist: '2026-12-11' } : { fehlt: true }])) }) });
    r.fulfill({ status: 400, contentType: 'application/json', body: '{"fehler":"Unbekannte Aktion"}' }); }); await ctx.route(/aiplatform\.googleapis\.com/, vertex);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(7000);
  console.log('Angebot erscheint:', await p.locator('.scrim h2:has-text("Handschrift")').count());
  await p.click('.scrim button:has-text("Einschalten")'); await p.waitForTimeout(800);
  console.log('Status:', await p.textContent('.scrim .phint')); await p.click('.scrim button:has-text("Schließen")');

  await p.click('.fab'); await p.waitForTimeout(900);
  // 1. Aufgabe über den Dialog
  await p.evaluate(() => openTaskDialog({ title: 'Exposé an Bank', notes: 'Aus der Notiz' })); await p.waitForTimeout(600);
  console.log('Dialog:', await p.textContent('.scrim h2'), '| Personen:', await p.locator('#task-who option').allTextContents(), '| Listen:', await p.locator('#task-list option').allTextContents());
  await p.selectOption('#task-who', 'jan@imh-hannover.de'); await p.selectOption('#task-list', 'team'); await p.fill('#task-due', '2026-12-11');
  await p.click('.scrim button:has-text("In IMH Chat anlegen")'); await p.waitForTimeout(600);
  console.log('Anlegen:', JSON.stringify(chat.req.find((x) => x.aktion === 'anlegen')));
  console.log('Toast:', await p.textContent('#toast'));
  const chip = await p.evaluate(() => { const it = state.note.pages.flatMap((pg) => pg.items).find((i) => i.task); return it && { task: it.task, txt: it.txt }; });
  console.log('Plakette:', JSON.stringify(chip));
  // 2. Plakette antippen → Status → erledigen
  await p.evaluate(() => { const pg = state.note.pages.find((pg) => pg.items.some((i) => i.task)); openTaskInfo(pg, pg.items.find((i) => i.task)); }); await p.waitForTimeout(600);
  console.log('Info:', await p.textContent('.scrim .sheet'), '| Link:', await p.getAttribute('.scrim a.btn', 'href'));
  await p.click('.scrim button:has-text("Als erledigt markieren")'); await p.waitForTimeout(500);
  console.log('Erledigt-Aufruf:', JSON.stringify(chat.req.filter((x) => x.aktion === 'erledigt')), '| lokal:', await p.evaluate(() => state.note.pages.flatMap((pg) => pg.items).find((i) => i.task).task.done));
  // 3. In IMH Chat wieder geöffnet → beim Abgleich zurück
  await p.evaluate(() => { window.__set = 1; }); 
  chat.done.A2 = false; await p.evaluate(() => refreshTaskChips(state.note)); await p.waitForTimeout(400);
  console.log('Nach Abgleich offen:', !(await p.evaluate(() => state.note.pages.flatMap((pg) => pg.items).find((i) => i.task).task.done)));
  // 4. Abschrift-To-do → IMH Chat
  await p.evaluate(() => Rec.start()); await p.waitForTimeout(7000); await p.evaluate(() => Rec.stop()); await p.waitForTimeout(6000);
  await p.evaluate(() => openAudioList()); await p.waitForTimeout(400);
  await p.click('.aulist button:has-text("Abschrift")'); await p.waitForTimeout(400);
  console.log('To-do-Zeile:', await p.textContent('.trtodos li'));
  await p.click('.trtodos button:has-text("IMH Chat")'); await p.waitForTimeout(700);
  console.log('Vorbelegt: Titel', await p.inputValue('#task-title'), '| wer', await p.inputValue('#task-who'), '| Frist', await p.inputValue('#task-due'), '| Notiz', JSON.stringify(await p.inputValue('#task-notes')));
  await p.click('.scrim button:has-text("In IMH Chat anlegen")'); await p.waitForTimeout(800);
  console.log('Nach Anlegen:', await p.textContent('.trtodos li'), '| gespeichert:', await p.evaluate(() => state.note.au[0].tr.sum.todos[0].chat));
  console.log('Plaketten gesamt:', await p.evaluate(() => state.note.pages.flatMap((pg) => pg.items).filter((i) => i.task).length));
  // 5. Fehlermeldung
  await p.click('.trsheet button:has-text("Schließen")').catch(() => {}); await p.keyboard.press('Escape');
  await p.evaluate(() => { document.querySelectorAll('.scrim').forEach((x) => x.remove()); });
  await ctx.route('https://imh-chat.web.app/notizbuch', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: '{"fehler":"Kein IMH-Chat-Konto für me@imh-hannover.de"}' }));
  await p.evaluate(() => { ChatTasks.info = { at: Date.now(), personen: [], listen: [] }; openTaskDialog({ title: 'X' }); }); await p.waitForTimeout(300);
  await p.click('.scrim button:has-text("In IMH Chat anlegen")'); await p.waitForTimeout(500);
  console.log('Fehler:', await p.textContent('.scrim p.phint'));
  console.log('Seitenfehler:', p.errs);
  await p.screenshot({ path: 'chat.png' });
  await b.close();
})();
