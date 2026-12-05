// „An IMH Chat senden“: Chat-Auswahl im Notizbuch, PDF über die Brücke (Aktionen chats/senden)
const { chromium } = require('playwright'); const { handle, GIS } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const req = [];
async function serve(route) { const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' }); const ext = path.extname(f); let body = fs.readFileSync(f);
  if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); body = t.slice(0, i) + 'Object.assign(window,{state,pdfShareSheet,sendToChat});' + t.slice(i); }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' }); }
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  let fail = false;
  await ctx.route('https://imh-chat.web.app/notizbuch', async (r) => { const x = JSON.parse(r.request().postData()); req.push(x);
    if (x.aktion === 'chats') { await new Promise((ok) => setTimeout(ok, 300)); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ chats: [{ id: 'g1', name: 'Bewertung Team', art: 'gruppe' }, { id: 'u1_u2', name: 'Jan Jansen', art: 'direkt' }], personen: [{ name: 'Ich Selbst', email: 'me@imh-hannover.de', ich: true }, { name: 'Jan Jansen', email: 'jan@imh-hannover.de' }, { name: 'Özlem Öz', email: 'oez@imh-hannover.de' }] }) }); }
    if (x.aktion === 'senden') { if (fail) return r.fulfill({ status: 400, contentType: 'application/json', body: '{"fehler":"Kein Zugriff auf diesen Chat"}' });
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ gesendet: true, chat: x.chat === 'g1' ? 'Bewertung Team' : 'Özlem Öz', chatId: x.chat || 'u1_u3' }) }); }
    r.fulfill({ status: 400, contentType: 'application/json', body: '{"fehler":"?"}' }); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));
  await p.click('.fab'); await p.waitForTimeout(900);
  const id = await p.evaluate(() => state.note.id);
  await p.evaluate((id) => pdfShareSheet(id), id); await p.waitForTimeout(200);
  const t0 = Date.now();
  await p.click('.scrim button:has-text("An IMH Chat senden")'); await p.waitForTimeout(800);
  console.log('Liste:', await p.locator('.chrow b').allTextContents(), '| Status:', await p.textContent('.chstat'));
  await p.fill('.chsheet input[type=search]', 'oz'); await p.waitForTimeout(100);
  console.log('Suche „oz“:', await p.locator('.chrow').allTextContents());
  await p.screenshot({ path: 'chatpdf.png' });
  await p.fill('.chsheet input[type=search]', ''); await p.fill('.chsheet input:not([type])', 'Bitte ansehen');
  await p.click('.chrow:has-text("Bewertung Team")'); await p.waitForTimeout(1500);
  const s = req.find((x) => x.aktion === 'senden');
  console.log('Senden:', JSON.stringify({ chat: s.chat, name: s.name, text: s.text, pdf: Buffer.from(s.base64, 'base64').slice(0, 5).toString(), kb: Math.round(s.base64.length * 3 / 4 / 1024) }), '| Dauer bis gesendet ms:', Date.now() - t0);
  console.log('Dialog zu:', await p.locator('.chsheet').count() === 0, '| Toast:', await p.textContent('#toast').catch(() => '-'));
  // zuletzt verwendet oben, neuer Direktchat, Fehler
  await p.evaluate((id) => pdfShareSheet(id), id); await p.click('.scrim button:has-text("An IMH Chat senden")'); await p.waitForTimeout(600);
  console.log('Reihenfolge:', await p.locator('.chrow').allTextContents());
  fail = true; await p.click('.chrow >> nth=0'); await p.waitForTimeout(1500);
  console.log('Fehler:', await p.textContent('.chstat'), '| Dialog offen:', await p.locator('.chsheet').count());
  fail = false; await p.fill('.chsheet input[type=search]', 'özlem'); await p.click('.chrow:has-text("Özlem")'); await p.waitForTimeout(1200);
  console.log('Direktchat:', JSON.stringify(req.filter((x) => x.aktion === 'senden').pop().person), '| Toast:', await p.textContent('#toast').catch(() => '-'));
  console.log('Seitenfehler:', p.errs);
  await b.close();
})();
