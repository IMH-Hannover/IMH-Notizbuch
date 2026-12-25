// Notizen als Kopie ans IMH CRM: Verknüpfen, Übertragen, Offline, Lösen, zweites Gerät, Mindmap, alter Pipedrive-Weg. CRM, Drive und Anmeldung sind nachgebaut, alle Namen erfunden.
// Aufruf aus einem Ordner außerhalb des Repos: node …/tests/run_crm.js [Gruppe]; Bildschirmfotos landen dort.
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), out = [], ok = (g, n, c, x) => { out.push([n, c]); console.log((c ? 'OK      ' : 'FEHLER  ') + g + ': ' + n + (c || x === undefined ? '' : ' → ' + JSON.stringify(x))); };
const INTERN = 'CRM,Sync,Auth,Store,Cloud,Ocr,state,createNote,openNote,closeNote,markDirtyAll,saveNote,openCrmDeals,openPdAttach,openDeal,updateNoteMeta,deleteNote,crmMerge,merge3,mmUpdate,mmItem,mmSelect,mmDealPop,mmRootId,mmEnc,mmDec,toggleInsertMenu,MMS,E,uid,A4H,kvGet,insertPages';
function serve(route) { const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html'; if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  const ext = path.extname(f); let body = fs.readFileSync(f); if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); body = t.slice(0, i) + `Object.assign(window,{${INTERN}});` + t.slice(i); }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }[ext] || 'application/octet-stream' }); }
// Nachbau von crmNotizbuch: Reihenfolge der Prüfungen und Antworten wie dort (IMH-CRM, functions/notizbuch)
function crmNachbau() {
  const deals = [{ id: 'd1', titel: 'Ahornweg 12', kontakt: 'Familie Beispiel', pipeline: 'Gutachten', phase: 'In Bearbeitung', status: 'offen' }, { id: 'd2', titel: '<img src=x onerror=boese=1>', kontakt: '', pipeline: 'Immobilien 1', phase: 'Neuer Lead', status: 'offen' }, { id: 'pd-deal-4711', titel: 'Seestraße 8', kontakt: 'Erika Muster', pipeline: 'Gutachten', phase: 'In Prüfung', status: 'offen' }];
  const k = { log: [], kopien: new Map(), stoer: null, deals };
  k.handle = async (route) => {
    const r = route.request(), h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' }, sende = (status, d) => route.fulfill({ status, headers: h, contentType: 'application/json', body: JSON.stringify(d) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    const d = r.postDataJSON(); k.log.push({ ...d, auth: r.headers().authorization }); if (k.stoer) { const s = k.stoer(d); if (s === 'netz') return route.abort(); if (s) return sende(...s); }
    if (d.aktion === 'suchen') return sende(200, { deals: deals.filter((x) => (x.titel + x.kontakt).toLowerCase().includes(d.suche.toLowerCase())), mehr: false });
    const id = d.pipedriveId !== undefined ? 'pd-deal-' + d.pipedriveId : d.deal, deal = deals.find((x) => x.id === id), key = id + '_' + d.notiz, l = k.kopien.get(key); if (!deal) return sende(404, { fehler: 'Nicht gefunden oder nicht freigeschaltet.' });
    const kopie = l && l.stand !== 'entfernt' ? { eigene: true, verknuepft: l.stand === 'aktiv', hash: l.d.hash, am: l.am } : null;
    if (d.aktion === 'deal') return sende(200, { deal, personen: ['Anna Alt', 'Ben Bau'], kopie }); if (d.aktion === 'verknuepfen') { k.kopien.set(key, { beendet: [], n: 0, d: {}, ...l, stand: 'aktiv', bestaetigt: [...(l?.bestaetigt || []), d.verknuepfung] }); return sende(200, { ok: true }); }
    if (['stand', 'uebertragen'].includes(d.aktion)) { if (l?.beendet.includes(d.verknuepfung)) return sende(412, { fehler: 'Diese Verknüpfung wurde gelöst.', grund: 'geloest' }); if (!l?.bestaetigt?.includes(d.verknuepfung)) return sende(412, { fehler: 'Diese Verknüpfung hast du nicht bestätigt.', grund: 'unbekannt' }); if (l.d.datei === d.datei && d.version < l.d.version) return sende(409, { fehler: 'Im CRM liegt schon eine neuere Fassung.', grund: 'aelter' }); }
    if (d.aktion === 'stand') return sende(200, l.d.hash === d.hash ? { schonDa: true, am: l.am } : { schonDa: false });
    if (d.aktion === 'uebertragen') {
      const am = new Date().toISOString(); k.kopien.set(key, { ...l, stand: 'aktiv', d, am, n: l.n + 1 }); return sende(200, { ok: true, am }); }
    if (d.aktion === 'loesen') { const e = l || { beendet: [], d: {} }; e.beendet.push(d.verknuepfung); e.stand = d.kopie === 'entfernen' || !l ? 'entfernt' : 'geloest'; if (e.stand === 'entfernt') e.d = { datei: e.d.datei, version: e.d.version }; k.kopien.set(key, e); return sende(200, { ok: true, kopie: e.stand === 'entfernt' ? 'entfernt' : 'bleibt' }); }
  };
  k.von = (a) => k.log.filter((x) => x.aktion === a); return k;
}
const W = (p, ms) => p.waitForTimeout(ms), bis = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const text = (p, t) => p.evaluate((t) => { const pg = state.note.pages[0]; pg.items = pg.items.filter((i) => i.t !== 2).concat({ t: 2, x: 60, y: 100, w: 600, z: 22, c: '#000000', txt: t, hw: false }); markDirtyAll(); }, t);
const ruhig = (p) => bis(() => p.evaluate(() => Sync.pending() === 0 && !Sync.running && !CRM.busy));
const verbinden = async (p) => { await p.evaluate(() => openCrmDeals()); const b = p.locator('button:has-text("Mit dem CRM verbinden")'); if (await b.count()) await b.click(); await p.waitForSelector('.crmsheet input[type=search]'); };
const verknuepfe = async (p, suche, titel) => { await p.fill('.crmsheet input[type=search]', suche); await p.locator('.crmsheet .pdrow', { hasText: titel }).click(); await p.click('button:has-text("Verknüpfen und übertragen")'); };
const zu = (p) => p.click('.crmsheet button:has-text("Schließen")');
const chip = (p) => p.evaluate(() => { const c = document.querySelector('#crmchip'); return c.hidden ? '' : c.title; });

const G = {
  async verknuepfen({ p, k, T, scopes }) {
    await p.evaluate(() => createNote('Andere Notiz')); await text(p, 'geht niemanden etwas an'); await W(p, 500); await p.evaluate(() => closeNote());
    await p.evaluate(() => createNote('Gespräch Ahornweg')); await text(p, 'Budget 320.000 €\n<b>fett</b>'); await p.evaluate(() => { state.note.au = [{ id: 'aufnahme1', t0: 1766000000000, dur: 65, mime: 'audio/webm', tr: { at: 1, segs: [[0, 'Sprecher 1', 'WORTLAUT DER ABSCHRIFT']], sum: { titel: 'Erstgespräch', kurz: 'Kurz gesagt.', punkte: ['Punkt A'], todos: [{ was: 'Exposé schicken' }] } } }]; markDirtyAll(); });
    await p.evaluate(() => openCrmDeals()); await W(p, 200); T('Erst Freigabe erklären', (await p.textContent('.crmsheet')).includes('E-Mail-Adresse bestätigen')); await p.click('button:has-text("Mit dem CRM verbinden")'); await p.waitForSelector('.crmsheet input[type=search]');
    T('Freigabe nur um die Adresse erweitert', scopes.some((s) => s.includes('userinfo.email') && s.includes('auth/drive')) && scopes.every((s) => !s.includes('gmail')), scopes);
    await p.fill('.crmsheet input[type=search]', 'ahorn'); await p.locator('.crmsheet .pdrow', { hasText: 'Ahornweg 12' }).click(); await p.waitForSelector('.crmwer'); const w = await p.textContent('.crmwer');
    T('Sagt vorher, wer es sieht und was übertragen wird', ['Anna Alt, Ben Bau', 'Gutachten', 'nach jeder Änderung', 'Tonaufnahmen', 'Drive'].every((x) => w.includes(x)), w); await p.screenshot({ path: 'crm_wer.png' });
    T('Vor der Bestätigung geht nichts hinaus', !k.von('uebertragen').length && !k.von('verknuepfen').length && !(await p.evaluate(() => state.note.crm.length)));
    await p.click('button:has-text("Verknüpfen und übertragen")'); T('Übertragen', await bis(() => k.von('uebertragen').length === 1)); const d = k.von('uebertragen')[0] || {}, alles = JSON.stringify(k.log);
    T('Titel, Text und Zusammenfassung', d.titel === 'Gespräch Ahornweg' && d.text.includes('Budget 320.000 €\n<b>fett</b>') && d.zusammenfassung.includes('Kurz gesagt.') && d.zusammenfassung.includes('Exposé schicken'), { ...d, pdf: 0 });
    T('PDF der Notiz', Buffer.from(d.pdf, 'base64').subarray(0, 5).toString() === '%PDF-' && d.pdf.length > 5000);
    T('Keine Aufnahme, keine Abschrift, keine andere Notiz', !/WORTLAUT|aufnahme1|niemanden|Andere Notiz|audio/.test(alles)); T('Fassung aus Drive', /^f\d+$/.test(d.datei) && d.version >= 1 && /^[0-9a-f]{64}$/.test(d.hash));
    T('Stand sichtbar', await bis(async () => /^CRM: im CRM, Stand \d\d:\d\d$/.test(await chip(p))), await chip(p)); await W(p, 300); await p.screenshot({ path: 'crm_dialog.png' });
    await verknuepfe(p, 'onerror', 'onerror'); T('Zweiter Deal', await bis(() => k.von('uebertragen').some((x) => x.deal === 'd2'))); T('Deal-Titel bleibt Text', !(await p.evaluate(() => window.boese)) && !(await p.locator('.crmsheet img').count())); T('Erster nicht noch einmal', k.von('uebertragen').filter((x) => x.deal === 'd1').length === 1);
    await zu(p); await p.screenshot({ path: 'crm_editor.png' });
  },
  async bearbeiten({ p, k, T }) {
    await p.evaluate(() => createNote('Bearbeiten')); await text(p, 'eins'); await verbinden(p); await verknuepfe(p, 'ahorn', 'Ahornweg 12'); await bis(() => k.von('uebertragen').length === 1); await zu(p); await ruhig(p);
    for (const t of ['zwei', 'drei', 'vier']) { await text(p, t); await W(p, 900); } await ruhig(p); await W(p, 2500);
    T('Beim Schreiben noch nichts', k.von('uebertragen').length === 1); T('Anzeige: Änderungen folgen', /Änderungen folgen/.test(await chip(p)), await chip(p));
    await p.click('#t-back'); T('Nach dem Schließen eine gebündelte Übertragung', await bis(() => k.von('uebertragen').length === 2) && k.von('uebertragen')[1].text === 'vier'); await ruhig(p);
    const id = k.von('uebertragen')[0].notiz; await p.evaluate((id) => updateNoteMeta(id, { pinned: true }), id); await ruhig(p); await p.evaluate(() => Sync.run()); await ruhig(p); await W(p, 2000); T('Nur angeheftet: keine Übertragung', k.von('uebertragen').length === 2);
    await p.evaluate((id) => openNote(id), id); await W(p, 400); await text(p, 'fünf'); await W(p, 900); await ruhig(p); await p.evaluate(() => { state.notes.get(state.note.id).updated -= 61000; CRM.soon(10); }); T('Auch offen nach einer Minute Ruhe', await bis(() => k.von('uebertragen').length === 3));
    T('Fassungen steigen', k.von('uebertragen').every((x, i, a) => !i || x.version > a[i - 1].version)); await p.evaluate(() => closeNote()); await ruhig(p);
    await p.evaluate((id) => deleteNote(id), id); T('Papierkorb: Hinweis, Kopie bleibt', (await p.textContent('#libtoast')).includes('Kopie')); await ruhig(p); await W(p, 1800); T('Aus dem Papierkorb geht nichts hinaus', k.von('uebertragen').length === 3 && !k.von('loesen').length);
  },
  async offline({ p, k, T }) {
    await p.evaluate(() => createNote('Offline')); await text(p, 'online'); await verbinden(p); await verknuepfe(p, 'ahorn', 'Ahornweg 12'); await bis(() => k.von('uebertragen').length === 1); await zu(p); await ruhig(p); const id = await p.evaluate(() => state.note.id);
    await p.context().setOffline(true); await text(p, 'unterwegs'); await W(p, 700); T('Anzeige offline', /Offline/.test(await chip(p)), await chip(p)); await p.click('#t-back'); await W(p, 1500); T('Offline nichts gesendet', k.von('uebertragen').length === 1);
    await p.context().setOffline(false); T('Danach nachgeholt', await bis(() => k.von('uebertragen').length === 2) && k.von('uebertragen')[1].text === 'unterwegs'); await ruhig(p);
    // Störung: Meldung, neuer Versuch, Neustart dazwischen
    k.stoer = (d) => (d.aktion === 'uebertragen' ? [503, { fehler: 'Gerade gestört.' }] : null); await p.evaluate((id) => openNote(id), id); await W(p, 400); await text(p, 'gestört'); await p.click('#t-back'); await bis(() => k.von('uebertragen').length === 3); await ruhig(p); await p.evaluate((id) => openNote(id), id); await W(p, 300);
    T('Fehler sichtbar', (await chip(p)) === 'CRM: Gerade gestört.', await chip(p)); await p.screenshot({ path: 'crm_fehler.png' }); await p.evaluate(() => closeNote()); k.stoer = null; await p.reload(); await W(p, 800); const n0 = k.von('uebertragen').length;
    await p.evaluate(async () => { await CRM.load(); for (const x of Object.values(CRM.st)) x.next = 0; CRM.soon(10); }); T('Nach Neustart erneut und gelungen', await bis(() => k.von('uebertragen').length === n0 + 1) && k.kopien.get('d1_' + id).d.text === 'gestört');
    k.stoer = (d) => (d.aktion === 'uebertragen' ? [404, { fehler: 'Nicht gefunden oder nicht freigeschaltet.' }] : null); await p.evaluate((id) => openNote(id), id); await W(p, 400); await text(p, 'ohne Recht'); await p.click('#t-back'); await bis(() => k.von('uebertragen').length === n0 + 2); await ruhig(p); await W(p, 2500); T('Ohne Recht: Meldung statt Dauerversuche', k.von('uebertragen').length === n0 + 2 && await p.evaluate(() => Object.values(CRM.st).some((x) => /freigeschaltet/.test(x.err)))); k.stoer = null;
    k.stoer = () => [401, { fehler: 'abgelaufen', grund: 'anmeldung' }]; await p.evaluate((id) => openNote(id), id); await W(p, 300); await text(p, 'Zugang abgelaufen'); await p.click('#t-back'); T('Abgelaufener Zugang wird verworfen', await bis(() => p.evaluate(() => !localStorage.getItem('imh:tok')))); k.stoer = null;
    await p.evaluate(() => { Auth.needsTap = false; Sync.run(); }); T('Mit neuem Zugang nachgeholt', await bis(() => k.kopien.get('d1_' + id).d.text === 'Zugang abgelaufen'));
  },
  async loesen({ p, k, T }) {
    await p.evaluate(() => createNote('Lösen')); await text(p, 'eins'); await verbinden(p); await verknuepfe(p, 'ahorn', 'Ahornweg 12'); await bis(() => k.von('uebertragen').length === 1); await ruhig(p); await p.locator('.crmlink button:has-text("Lösen")').click(); await W(p, 200); await p.screenshot({ path: 'crm_loesen.png' });
    T('Fragt nach der Kopie', await p.locator('button:has-text("Kopie behalten")').count() === 1 && !k.von('loesen').length); await p.click('button:has-text("Kopie behalten")'); T('Behalten gemeldet', await bis(() => k.von('loesen').length === 1) && k.von('loesen')[0].kopie === 'behalten'); T('Anzeige weg', (await chip(p)) === '');
    await zu(p); await text(p, 'nach dem Lösen'); await W(p, 500); await p.click('#t-back'); await ruhig(p); await W(p, 2000); T('Danach keine Übertragung', k.von('uebertragen').length === 1);
    const id = k.von('uebertragen')[0].notiz; await p.evaluate((id) => openNote(id), id); await W(p, 400); await verbinden(p); await verknuepfe(p, 'ahorn', 'Ahornweg 12'); T('Neu verknüpft mit neuer Kennung', await bis(() => k.von('uebertragen').length === 2) && k.von('uebertragen')[1].verknuepfung !== k.von('uebertragen')[0].verknuepfung); await ruhig(p);
    await p.context().setOffline(true); await p.locator('.crmlink button:has-text("Lösen")').click(); await p.click('button:has-text("Kopie entfernen")'); await W(p, 400); T('Offline gelöst: sagt, dass es aussteht', (await p.textContent('.crmlinks')).includes('noch nicht entfernt'), await p.textContent('.crmlinks'));
    await p.context().setOffline(false); T('Entfernen nachgeholt', await bis(() => k.von('loesen').length === 2) && k.von('loesen')[1].kopie === 'entfernen'); T('Hinweis verschwindet', await bis(async () => !(await p.textContent('.crmlinks')).includes('noch nicht entfernt')));
    // Auftrag überlebt das endgültige Löschen der Notiz und einen Neustart
    await verknuepfe(p, 'ahorn', 'Ahornweg 12'); await bis(() => k.von('uebertragen').length === 3); await ruhig(p); k.stoer = (d) => (d.aktion === 'loesen' ? [503, { fehler: 'gestört' }] : null); await p.locator('.crmlink button:has-text("Lösen")').click(); await p.click('button:has-text("Kopie entfernen")'); await bis(() => k.von('loesen').length === 3); await zu(p); await p.click('#t-back'); await ruhig(p);
    await p.evaluate((id) => updateNoteMeta(id, { deleted: true }), id); await ruhig(p); k.stoer = null; await p.reload(); await W(p, 800); await p.evaluate(async () => { await CRM.load(); for (const x of CRM.weg) x.next = 0; CRM.soon(10); }); T('Entfernen auch nach endgültigem Löschen der Notiz', await bis(() => k.kopien.get('d1_' + id).stand === 'entfernt'));
  },
  async untergeschoben({ p, k, T }) {
    await p.evaluate(() => createNote('Geteilt')); await text(p, 'vertraulich'); await W(p, 500); await p.evaluate(() => { state.note.crm = [{ id: 'd1', t: 'Ahornweg 12', p: 'Gutachten', von: Auth.email.toLowerCase(), v: 'untergeschoben-000001', am: 1 }, { id: 'd2', t: 'Zweiter', p: 'x', von: Auth.email.toLowerCase(), v: 'untergeschoben-000002', am: 2, aus: 3, w: 'entfernen' }]; markDirtyAll(); }); await W(p, 500); await p.click('#t-back');
    T('Gerät fragt das CRM', await bis(() => k.von('stand').length === 1)); await ruhig(p); await W(p, 1500); T('Untergeschobene Verknüpfung überträgt nichts', !k.von('uebertragen').length && !JSON.stringify(k.log).includes('vertraulich') && !JSON.stringify(k.log).includes('Geteilt')); T('Untergeschobenes Lösen löscht nichts', !k.von('loesen').length);
    await p.evaluate(() => openNote([...state.notes.keys()][0])); await W(p, 400); T('Wird gemeldet', /nicht bestätigt/.test(await chip(p)), await chip(p));
    k.stoer = () => [403, { fehler: 'Freigabe fehlt.', grund: 'email' }]; await text(p, 'neu'); await p.click('#t-back'); await bis(() => k.von('stand').length === 2); await ruhig(p); k.stoer = null; const n = k.log.length; await p.evaluate(() => openNote([...state.notes.keys()][0])); await W(p, 300); await verbinden(p); T('Nach dem Verbinden sofort neuer Versuch', await bis(() => k.log.length > n, 5000));
  },
  async geraete({ p, k, T, neu }) {
    await p.evaluate(() => createNote('Zwei Geräte')); await text(p, 'eins'); await verbinden(p); await verknuepfe(p, 'ahorn', 'Ahornweg 12'); await bis(() => k.von('uebertragen').length === 1); await zu(p); await ruhig(p); await p.click('#t-back'); await ruhig(p); const id = k.von('uebertragen')[0].notiz;
    const q = await neu({ width: 390, height: 844 }); await q.click('.welcome .gbtn'); T('Verknüpfung kommt auf dem zweiten Gerät an', await bis(() => q.evaluate((id) => !!state.notes.get(id)?.crm?.length, id))); await ruhig(q); await bis(() => k.von('stand').length > 1); await W(q, 1500);
    T('Zweites Gerät sendet Vorhandenes nicht noch einmal', k.von('uebertragen').length === 1); await q.evaluate((id) => openNote(id), id); await W(q, 600); T('Zeigt den Stand', /Stand \d\d:\d\d/.test(await chip(q)), await chip(q)); await q.evaluate(() => document.querySelector('.textedit')?.blur()); await q.screenshot({ path: 'crm_handy_editor.png' });
    await q.evaluate(() => localStorage.setItem('imh:crmid', '1')); await q.evaluate(() => openCrmDeals()); await W(q, 400); await q.screenshot({ path: 'crm_handy.png' }); T('Handy: nichts ragt heraus', await q.evaluate(() => { const s = document.querySelector('.crmsheet'); return s.scrollWidth <= s.clientWidth + 1; }));
    await q.locator('.crmlink button:has-text("Lösen")').click(); await q.click('button:has-text("Kopie entfernen")'); await bis(() => k.von('loesen').length === 1); await ruhig(q);
    // Gerät 1 weiß davon noch nichts und ändert die Notiz
    await p.evaluate((id) => openNote(id), id); await W(p, 300); await text(p, 'zwei'); await p.click('#t-back'); await p.evaluate(() => Sync.run()); await ruhig(p); await W(p, 2500); await ruhig(p);
    T('Gelöst bleibt gelöst', await p.evaluate((id) => state.notes.get(id).crm.every((l) => l.aus), id) && k.kopien.get('d1_' + id).stand === 'entfernt', await p.evaluate((id) => state.notes.get(id).crm, id));
    T('Zusammenführen: Verknüpfungen beider Geräte bleiben, Lösen gewinnt', await p.evaluate(() => { const a = { id: 'x', v: 'v1', am: 1 }, b = { id: 'y', v: 'v2', am: 2 }, r = crmMerge([a, b], [{ ...a, aus: 5, w: 'entfernen' }]), m = merge3({ updated: 2, pages: [], crm: [a] }, { updated: 1, pages: [], crm: [b] }, null); return r.length === 2 && r[0].aus === 5 && !r[1].aus && m.crm.length === 2 && JSON.stringify(crmMerge(r, [a, b])) === JSON.stringify(crmMerge([a, b], r)); }));
  },
  async altbestand({ p, k, T, pd }) {
    await p.evaluate(() => { localStorage.setItem('imh:pd', 'TESTKEY'); createNote('Alt'); state.note.pd = [{ id: 4711, title: 'Seestraße 8', org: '' }]; }); await text(p, 'alt'); await W(p, 500); await p.click('#t-back'); await ruhig(p); await W(p, 2000); T('Alte Pipedrive-Verknüpfung überträgt nichts von selbst', !k.log.length && !pd.length);
    await p.evaluate(() => openNote([...state.notes.keys()][0])); await W(p, 400); await verbinden(p); T('Wird angeboten', (await p.textContent('.crmlinks')).includes('überträgt nichts')); await p.click('button:has-text("Im CRM verknüpfen")'); await p.waitForSelector('.crmwer'); T('Trifft den übernommenen Deal', k.von('deal')[0].pipedriveId === 4711 && !k.von('uebertragen').length);
    await p.click('button:has-text("Verknüpfen und übertragen")'); T('Erst nach Bestätigung', await bis(() => k.von('uebertragen').length === 1) && k.von('uebertragen')[0].deal === 'pd-deal-4711'); T('Nicht mehr doppelt angeboten', !(await p.locator('button:has-text("Im CRM verknüpfen")').count()));
    await p.click('button:has-text("Pipedrive benutzen")'); await W(p, 300); T('Pipedrive-Weg über Einstellung', (await p.textContent('.pdsheet h2')).includes('Pipedrive')); await p.reload(); await W(p, 800); await p.evaluate(() => openNote([...state.notes.keys()][0])); await W(p, 500); await p.evaluate(() => openDeal()); await W(p, 300); T('Einstellung bleibt', (await p.textContent('.pdsheet h2')).includes('Pipedrive'));
    await p.locator('.pdsheet .pdrow', { hasText: 'Seestraße' }).click(); await p.click('.pdsheet button:has-text("Anhängen")'); T('Anhängen an Pipedrive geht weiter', await bis(() => pd.some((x) => x.endsWith('/files')))); await p.evaluate(() => openDeal()); await W(p, 200); await p.click('button:has-text("CRM benutzen")'); await W(p, 300); T('Und zurück', (await p.textContent('.crmsheet h2')).includes('CRM'));
  },
  async mindmap({ p, k, T }) {
    await p.evaluate(async () => { createNote('Karte', [{ id: uid(), h: A4H, bg: null, tpl: 'mindmap', paper: '#fffdf9' }]); }); await W(p, 800); await p.evaluate(() => localStorage.setItem('imh:crmid', '1'));
    await p.evaluate(() => { const pg = state.note.pages[0], r = mmRootId(pg); mmUpdate(pg, r, { tx: 'Projekt Ahornweg' }); mmSelect(pg, r); mmDealPop(document.querySelector('#stage')); }); await p.fill('#mmpop input', 'ahorn'); await p.locator('#mmpop .mmopt', { hasText: 'Ahornweg 12' }).click(); await W(p, 1200);
    T('Deal am Knoten', await p.evaluate(() => { const pg = state.note.pages[0], n = mmItem(pg, mmRootId(pg)); return n.crm?.id === 'd1' && mmDec(mmEnc(n)).crm.id === 'd1' && mmDec(mmEnc({ ...n, crm: undefined, pd: { id: 7, t: 'x' } })).pd.id === 7; })); await ruhig(p); await W(p, 1800); T('Der Knoten allein überträgt nichts', !k.von('uebertragen').length);
    await p.evaluate(() => { const pg = state.note.pages[0]; mmSelect(pg, mmRootId(pg)); mmDealPop(document.querySelector('#stage')); }); T('Link ins CRM', (await p.getAttribute('#mmpop a.mmopt', 'href')) === 'https://imh-crm.web.app/#karte/d1'); await p.screenshot({ path: 'crm_mindmap.png' });
    await p.click('#mmpop button:has-text("Ganze Notiz an den Deal")'); await p.waitForSelector('.crmwer'); await p.click('button:has-text("Verknüpfen und übertragen")'); T('Ganze Mindmap übertragen, als Gliederung', await bis(() => k.von('uebertragen').length === 1) && k.von('uebertragen')[0].text === 'Projekt Ahornweg', k.von('uebertragen')[0]?.text);
  },
};
(async () => {
  const b = await chromium.launch(), want = process.argv[2];
  await Promise.all(Object.entries(G).filter(([n]) => !want || n === want).map(async ([g, fn]) => {
    // je Gruppe ein eigener Drive-Nachbau
    delete require.cache[require.resolve('./drivemock')]; const { handle, GIS } = require('./drivemock'), k = crmNachbau(), pd = [], ctxs = [], alle = [], scopes = [];
    const neu = async (viewport) => {
      const ctx = await b.newContext({ viewport, serviceWorkers: 'block' }); ctxs.push(ctx); ctx.setDefaultTimeout(8000); await ctx.exposeFunction('__scope', (s) => { scopes.push(s); });
      await ctx.route('http://localhost:8765/**', serve); await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS.replace('requestAccessToken:()=>setTimeout(', 'requestAccessToken:(x)=>(x&&x.scope&&window.__scope(x.scope),0)||setTimeout(') })); await ctx.route('https://www.googleapis.com/**', handle); await ctx.route('https://fonts.g*/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
      await ctx.route('https://europe-west3-imh-chat.cloudfunctions.net/crmNotizbuch', k.handle); await ctx.route(/pipedrive\.com/, (r) => { const u = new URL(r.request().url()); pd.push(u.pathname); r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: { id: 1 } }) }); });
      await ctx.addInitScript(() => localStorage.setItem('imh:cloudasked', '1')); const p = await ctx.newPage(); p.on('pageerror', (e) => alle.push(e.message)); await p.goto('http://localhost:8765/'); await W(p, 500); return p;
    };
    const T = (n, c, x) => ok(g, n, !!c, x); let p;
    try { p = await neu({ width: 1280, height: 860 }); await p.click('.welcome .gbtn'); await p.waitForFunction(() => Sync.last > 0 && !Sync.running, null, { timeout: 15000 }); await p.evaluate(() => { localStorage.setItem('imh:cloudasked', '1'); }); await fn({ p, k, T, neu, pd, scopes }); }
    catch (e) { ok(g, 'Abbruch', false, e.message.slice(0, 400)); await p?.screenshot({ path: `abbruch_crm_${g}.png` }).catch(() => {}); }
    T('keine Seitenfehler', !alle.length, alle); for (const c of ctxs) await c.close();
  }));
  await b.close(); console.log(`${out.filter((x) => x[1]).length} von ${out.length} OK`); process.exit(out.every((x) => x[1]) ? 0 : 1);
})();
