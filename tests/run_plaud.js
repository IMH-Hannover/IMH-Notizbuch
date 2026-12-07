// Audio-Import und Plaud-Abgleich (Android-Brücke und Plaud-Schnittstelle nachgebaut)
const { chromium } = require('playwright'); const { handle, GIS } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
async function serve(route) { const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' }); const ext = path.extname(f); let body = fs.readFileSync(f); if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); t = t.slice(0, i) + 'Object.assign(window,{state,Plaud,importAny,Cloud,Store,Transcribe});' + t.slice(i); body = t; } route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' }); }
async function vertex(route) {
  const r = route.request(); if (r.method() === 'GET') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ publisherModels: [{ name: 'publishers/google/models/gemini-2.5-flash' }] }) });
  const parts = JSON.parse(r.postData()).contents[0].parts; let txt;
  if (parts.some((p) => p.inlineData)) txt = JSON.stringify({ segmente: [{ s: 0.5, sp: 'Sprecher 1', t: 'Wir besprechen die Wohnung in Halle.' }] });
  else if (/Antworte nur mit OK/.test(parts[0].text)) txt = 'OK';
  else txt = JSON.stringify({ titel: 'Besprechung Wohnung Halle', kurz: 'Kurzes Gespräch über Halle.', punkte: ['Rendite prüfen'], todos: [], entscheidungen: [], offen: [] });
  route.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: txt }] } }] }) });
}
// nachgebaute Android-Hülle mit Plaud-Antworten
const NATIVE = `(() => {
  const wav = (sec) => { const sr = 8000, n = sr * sec, dv = new DataView(new ArrayBuffer(44 + n * 2)); const ws = (p, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(p + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); ws(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); ws(36, 'data'); dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.sin(i / 5) * 8000, true); return new Uint8Array(dv.buffer); };
  const files = {}, log = window.__plaudLog = [];
  const reply = (id, st, out) => setTimeout(() => window.__imhHttp(id, st, out), 30);
  window.IMHNative = {
    version: () => 9, penButton: () => false, lastTouch: () => '', keyboard: () => 0,
    signIn: () => setTimeout(() => window.__imhAuth({ access_token: 'tok', expires_in: 3600 }), 50), refresh: () => setTimeout(() => window.__imhAuth({ access_token: 'tok', expires_in: 3600 }), 50), signOut: () => {},
    http(id, method, url, headers, body, toFile) {
      const u = new URL(url), h = headers ? JSON.parse(headers) : {}; log.push(method + ' ' + u.host + u.pathname + ' ' + (h.Authorization || ''));
      if (toFile) { files[id] = wav(6); return reply(id, 200, String(files[id].length)); }
      const J = (o) => reply(id, 200, JSON.stringify(o));
      if (u.pathname === '/auth/otp-send-code') return u.host === 'api.plaud.ai' ? J({ status: -302, msg: 'user region mismatch', data: { domains: { api: 'https://api-euc1.plaud.ai/' } } }) : J({ status: 0, token: 'OTP1' });
      if (u.pathname === '/auth/otp-login') return JSON.parse(body).code === '123456' ? J({ status: 0, access_token: 'UT1' }) : J({ status: -1, msg: 'code error' });
      if (u.pathname.startsWith('/team-app/workspaces/list')) return J({ status: 0, data: { workspaces: [{ workspace_id: 'W9', workspace_type: '0' }] } });
      if (u.pathname.startsWith('/user-app/auth/workspace/token/W9')) return J({ status: 0, data: { workspace_token: 'WT1' } });
      // Konto ist auf Plaud 4.0 umgestellt: alte Liste verweigert, neue Dateiablage file-app v4
      if (u.pathname === '/file/simple/web') return J({ status: -1, msg: 'Account migrated to 4.0. Please update and reinitialize.' });
      if (u.pathname === '/file-app/v4/recordings/all') { if (h.Authorization !== 'Bearer WT1') return J({ status: 0, data: { items: [], next_cursor: '' } }); const now = Date.now();
        return J({ status: 0, data: { next_cursor: '', items: [{ file_id: 'f_neu', node_id: 'n1', name: '12-06 Beratung Kapitalanlage Halle', created_at_show_ms: now - 3600e3, duration_ms: 6000 }, { file_id: 'f_ohne', name: '2026-12-06 10:15:00', created_at_show_ms: now - 1800e3, duration_ms: 6000 }, { file_id: 'f_alt', name: 'Alt', created_at_show_ms: now - 40 * 864e5, duration_ms: 6000 }, { node_id: 'ordner' }] } }); }
      if (u.pathname.startsWith('/file-app/v4/files/detail/')) return J({ status: 0, data: { meta: { file_id: u.pathname.split('/').pop() }, objects: [{ object_type: 'TRANSCRIPT', content_url: 'https://s3.example.com/t.json' }, { object_type: 'AUDIO', content_url: 'https://s3.example.com/a.mp3?X-Amz-Expires=600' }] } });
      reply(id, 404, '{}');
    },
    httpRead(id, off, len) { const b = files[id].subarray(off, off + len); let s = ''; for (const c of b) s += String.fromCharCode(c); return btoa(s); },
    httpDone(id) { delete files[id]; },
  };
})();`;
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(NATIVE);
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  await ctx.route(/aiplatform\.googleapis\.com/, vertex);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000);
  await p.evaluate(() => { localStorage.setItem('imh:cloudasked', '1'); document.querySelectorAll('.scrim').forEach((x) => x.remove()); });
  await p.evaluate(() => Cloud.enable()).catch((e) => console.log('Cloud', e.message)); console.log('Cloud an:', await p.evaluate(() => Cloud.on()));
  // 1. Audiodatei als Notiz (Bibliothek)
  const n0 = await p.evaluate(() => state.notes.size);
  await p.evaluate(async () => { const sr = 8000, n = sr * 6, dv = new DataView(new ArrayBuffer(44 + n * 2)); const ws = (q, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(q + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); ws(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); ws(36, 'data'); dv.setUint32(40, n * 2, true);
    await importAny([new File([dv.buffer], 'Termin Müller.wav', { type: 'audio/wav' })], 'lib'); });
  await p.waitForTimeout(5000);
  const imp = await p.evaluate(async () => { const m = [...state.notes.values()].find((x) => x.title === 'Termin Müller'); const r = m && await Store.get('notes', m.id); return r && { au: r.au.length, dur: r.au[0].dur, mime: r.au[0].mime, tr: !!r.au[0].tr, items: r.pages[0].items.length }; });
  console.log('Import:', JSON.stringify(imp), '| neue Notizen:', (await p.evaluate(() => state.notes.size)) - n0);
  // 2. Plaud verbinden über den Dialog
  await p.click('.ibtn[title="Mehr"]'); await p.click('.lmenu button:has-text("Plaud")');
  await p.fill('.scrim input[type=email]', 'test@example.com'); await p.click('.scrim button:has-text("Code anfordern")'); await p.waitForTimeout(400);
  await p.fill('.scrim input[autocomplete=one-time-code]', '123456'); await p.click('.scrim button:has-text("Verbinden")'); await p.waitForTimeout(9000);
  console.log('cfg:', await p.evaluate(() => { const c = Plaud.cfg; return JSON.stringify({ api: c.api, ut: c.ut, wt: c.wt, err: c.err }); }));
  const notes = await p.evaluate(async () => { const out = []; for (const m of state.notes.values()) { if (!m.aus) continue; const r = await Store.get('notes', m.id); out.push({ t: r.title, src: r.au[0].src, tr: !!r.au[0].tr, items: r.pages[0].items.length }); } return out; });
  console.log('Plaud-Notizen:', JSON.stringify(notes));
  // 3. zweiter Abgleich: keine Doppelten
  const k = await p.evaluate(() => Plaud.sync(true)); console.log('zweiter Abgleich neu:', k, '| Aufrufe:', (await p.evaluate(() => window.__plaudLog)).length);
  await p.screenshot({ path: 'plaud_bibliothek.png' });
  await p.click('text=Besprechung Wohnung Halle'); await p.waitForTimeout(2500); await p.screenshot({ path: 'plaud_notiz.png' });
  console.log('Fehler:', p.errs);
  await b.close();
})();
