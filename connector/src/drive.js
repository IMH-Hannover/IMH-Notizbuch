// Google Drive mit den Rechten der angemeldeten Person (wie „Google Drive“ und „Synchronisierung“ in index.html).
// Ablage je Notizbuch: Ordner „IMH Notizbuch“ (persönlich) bzw. geteilter Ordner mit appProperty imhSpace=1:
//   notiz_<id>.json, _bibliothek.json (Ordner + Übersicht), _suche.json (Suchtext inkl. erkannter Handschrift, schreibt die App),
//   Bilder/, Vorschau/ (jede Seite als JPG, appProperties noteId/pageId)
"use strict";
const DRIVE = "https://www.googleapis.com/drive/v3", UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";

class DriveFehler extends Error { constructor(status, text) { super("Google Drive " + status + (text ? ": " + text : "")); this.status = status; } }

/* ctx: { token(neu?) → Zugangstoken, fetch } */
function erstelleDrive(ctx) {
  const f = ctx.fetch || fetch;
  async function anfrage(url, opts = {}, nochmal = true) {
    const r = await f(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: "Bearer " + await ctx.token() } });
    if (r.status === 401 && nochmal) { await ctx.token(true); return anfrage(url, opts, false); }
    if (!r.ok) { const t = (await r.text().catch(() => "")).slice(0, 300); throw new DriveFehler(r.status, t); }
    return r;
  }
  const json = async (url, opts) => (await anfrage(url, opts)).json();
  async function list(q, fields = "id,name,version,modifiedTime,description,appProperties") {
    const out = []; let page = "";
    do {
      const r = await json(`${DRIVE}/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(${fields})&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${page ? "&pageToken=" + page : ""}`);
      out.push(...(r.files || [])); page = r.nextPageToken || "";
    } while (page);
    return out;
  }
  function multipart(meta, data, type) {
    const b = "nb" + Math.random().toString(36).slice(2);
    return { body: Buffer.concat([Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`), Buffer.from(data), Buffer.from(`\r\n--${b}--`)]), type: "multipart/related; boundary=" + b };
  }
  const create = (meta, data, type) => { const m = multipart(meta, data, type); return json(`${UPLOAD}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,version`, { method: "POST", headers: { "Content-Type": m.type }, body: m.body }); };
  const update = (id, data, type, meta = {}) => { const m = multipart(meta, data, type); return json(`${UPLOAD}/files/${id}?uploadType=multipart&supportsAllDrives=true&fields=id,name,version`, { method: "PATCH", headers: { "Content-Type": m.type }, body: m.body }); };
  const meta = (id, fields = "id,name,version,modifiedTime") => json(`${DRIVE}/files/${id}?fields=${fields}&supportsAllDrives=true`);
  const download = (id) => anfrage(`${DRIVE}/files/${id}?alt=media&supportsAllDrives=true`);
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  async function ordner(name, parent, anlegen = true) {
    const x = (await list(`name='${esc(name)}' and mimeType='${FOLDER}' and '${parent}' in parents and trashed=false`, "id,name"))[0];
    if (x || !anlegen) return x ? x.id : null;
    return (await json(`${DRIVE}/files?supportsAllDrives=true&fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }) })).id;
  }
  return { list, create, update, meta, download, json, ordner, esc };
}

module.exports = { erstelleDrive, DriveFehler, DRIVE, FOLDER };
