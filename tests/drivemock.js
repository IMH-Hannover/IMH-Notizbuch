// Minimaler Google-Drive-Nachbau für Tests
let seq = 1; const files = new Map(); const log = []; const calls = { changes: 0 }; // log: Änderungsliste (Datei-IDs in Reihenfolge)
function mk(meta, content) { const id = 'f' + (seq++); const f = { id, name: meta.name, mimeType: meta.mimeType || 'application/octet-stream', parents: meta.parents || [], appProperties: meta.appProperties || {}, description: meta.description, version: 1, trashed: false, content: content || Buffer.alloc(0), modifiedTime: new Date().toISOString() }; files.set(id, f); log.push(id); return f; }
function match(f, q) {
  if (/trashed=false/.test(q) && f.trashed) return false;
  let m;
  const re = /name='([^']*)'/g; while ((m = re.exec(q))) if (f.name !== m[1]) return false;
  { const cs = [...q.matchAll(/name contains '([^']*)'/g)].map((x) => x[1]); if (cs.length && !cs.some((c) => f.name.includes(c))) return false; }
  if ((m = /appProperties has \{ key='([^']+)' and value='([^']+)' \}/.exec(q)) && (f.appProperties || {})[m[1]] !== m[2]) return false;
  if ((m = /'([^']+)' in parents/.exec(q))) { const p = m[1] === 'root' ? 'root' : m[1]; if (!f.parents.includes(p)) return false; }
  if (/mimeType='application\/vnd.google-apps.folder'/.test(q) && f.mimeType !== 'application/vnd.google-apps.folder') return false;
  if (/mimeType='application\/pdf' or mimeType contains 'image\/'/.test(q) && !(f.mimeType === 'application/pdf' || f.mimeType.startsWith('image/'))) return false;
  return true;
}
const USERS = { tokB: { emailAddress: 'dirk@test.de', displayName: 'Dirk Warneke' } }; const who = (req) => USERS[(req.headers()['authorization'] || '').replace('Bearer ', '')] || { emailAddress: 'jan@test.de', displayName: 'Jan' };
const pub = (f) => ({ mimeType: f.mimeType, description: f.description, parents: f.parents, size: f.content ? String(f.content.length) : undefined, lastModifyingUser: f.lmu, id: f.id, name: f.name, version: String(f.version), modifiedTime: f.modifiedTime, appProperties: f.appProperties, ownedByMe: true, capabilities: { canEdit: true, canShare: true } });
const perms = [];
function parseMultipart(buf, ctype) {
  const b = /boundary=(.+)$/.exec(ctype)[1]; const s = buf.toString('latin1');
  const parts = s.split('--' + b).slice(1, -1).map((p) => { const i = p.indexOf('\r\n\r\n'); return p.slice(i + 4, p.length - 2); });
  return { meta: JSON.parse(Buffer.from(parts[0], 'latin1').toString('utf8')), data: Buffer.from(parts[1], 'latin1') };
}
async function handle(route) {
  const req = route.request(), url = new URL(req.url()), method = req.method();
  const json = (o, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(o) });
  if (url.pathname === '/drive/v3/changes/startPageToken') return json({ startPageToken: String(log.length) });
  if (url.pathname === '/drive/v3/changes') { calls.changes++; const t = +url.searchParams.get('pageToken'); return json({ newStartPageToken: String(log.length), changes: [...new Set(log.slice(t))].map((id) => ({ fileId: id, file: pub(files.get(id)) })) }); }
  if (url.pathname === '/drive/v3/about') return json({ user: who(req) });
  if (url.pathname === '/drive/v3/files' && method === 'GET') { const q = url.searchParams.get('q'); return json({ files: [...files.values()].filter((f) => match(f, q)).map(pub) }); }
  if (url.pathname === '/drive/v3/files' && method === 'POST') { const meta = JSON.parse(req.postData()); return json(pub(mk(meta))); }
  let m;
  if ((m = /^\/drive\/v3\/files\/([^/]+)\/permissions$/.exec(url.pathname))) { if (method === 'POST') { const b = JSON.parse(req.postData()); perms.push({ file: m[1], ...b }); return json({ id: 'p' + perms.length }); } return json({ permissions: [{ type: 'user', role: 'owner', emailAddress: 'jan@test.de', displayName: 'Jan' }, ...perms.filter((p) => p.file === m[1]).map((p) => ({ type: 'user', role: p.role, emailAddress: p.emailAddress }))] }); }
  if ((m = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname))) {
    const f = files.get(m[1]); if (!f) return json({ error: 'nf' }, 404);
    if (method === 'GET' && url.searchParams.get('alt') === 'media') return route.fulfill({ status: 200, body: f.content, contentType: f.mimeType });
    if (method === 'GET') return json(pub(f));
    if (method === 'PATCH') { const meta = JSON.parse(req.postData()); Object.assign(f, meta); f.version++; log.push(f.id); return json(pub(f)); }
  }
  if (url.pathname === '/upload/drive/v3/files' && method === 'POST') { const { meta, data } = parseMultipart(req.postDataBuffer(), req.headers()['content-type']); const nf = mk(meta, data); nf.lmu = who(req); return json(pub(nf)); }
  if ((m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)) && method === 'PATCH') {
    const f = files.get(m[1]); if (!f) return json({ error: 'nf' }, 404);
    const { meta, data } = parseMultipart(req.postDataBuffer(), req.headers()['content-type']); Object.assign(f, meta); f.content = data; f.version++; log.push(f.id); f.lmu = who(req); f.modifiedTime = new Date().toISOString(); return json(pub(f));
  }
  return json({ error: 'unhandled ' + method + ' ' + url.pathname }, 400);
}
const GISt = (t) => `window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:'${t}',expires_in:3600}),50)}),revoke:(t,cb)=>cb&&cb()}}};`;
const GIS = `window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:'tok',expires_in:3600}),50)}),revoke:(t,cb)=>cb&&cb()}}};`;
module.exports = { mk, files, handle, GIS, GISt, perms, log, calls };
