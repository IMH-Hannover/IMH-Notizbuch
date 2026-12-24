// Mindmap-Seitentyp: Stift (Tablet) und Maus/Tastatur (PC). Aufruf aus einem Arbeitsordner außerhalb des Repos.
const { chromium } = require('playwright'); const { handle, GIS } = require('./drivemock'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EXPOSE = 'Object.assign(window,{state,MMS,mmLayout,mmItems,mmItem,mmRect,mmAdd,mmUpdate,encodeItem,decodeItem,merge3,createNote,formPages,E,undo,fullText,Ocr,paintPage,mmOutline,Cloud,metaOf,mmNodeAt});';
async function serve(route) {
  const u = new URL(route.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  const ext = path.extname(f); let body = fs.readFileSync(f);
  if (ext === '.html') { let t = body.toString(); const i = t.lastIndexOf('})();'); body = t.slice(0, i) + EXPOSE + t.slice(i); }
  route.fulfill({ status: 200, body, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' });
}
const ok = (name, cond, extra = '') => console.log((cond ? 'OK   ' : 'FEHL ') + name + (extra ? ' – ' + extra : ''));
// Zeiger-Ereignisse mit pointerType (Stift / Maus / Finger) direkt an die Zeichenfläche
async function ptr(p, type, pts, opt = {}) {
  await p.evaluate(({ type, pts, opt }) => {
    const st = document.getElementById('stage'), r = st.getBoundingClientRect(), id = 7 + Math.floor(Math.random() * 1000);
    const ev = (k, [x, y]) => new PointerEvent(k, { bubbles: true, cancelable: true, pointerId: id, pointerType: type, isPrimary: true, clientX: r.left + x, clientY: r.top + y, button: 0, buttons: k === 'pointerup' ? 0 : 1, pressure: k === 'pointerup' ? 0 : 0.5, width: 1, height: 1 });
    const tgt = document.elementFromPoint(r.left + pts[0][0], r.top + pts[0][1]) || st;
    tgt.dispatchEvent(ev('pointerdown', pts[0])); for (const q of pts.slice(1)) st.dispatchEvent(ev('pointermove', q)); st.dispatchEvent(ev('pointerup', pts[pts.length - 1]));
  }, { type, pts, opt });
}
const scribble = (x, y, w) => { const out = []; for (let i = 0; i <= 24; i++) out.push([x + i * w / 24, y + Math.sin(i / 2) * 9]); return out; };
const scr = (p, id) => p.evaluate((id) => { const pg = state.note.pages[0], r = mmRect(pg, id); const [a, b] = E.toScreen(pg, r[0], r[1]), [c, d] = E.toScreen(pg, r[2], r[3]), q = document.getElementById('stage').getBoundingClientRect(); return { x: (a + c) / 2, y: (b + d) / 2, x0: a, y0: b, x1: c, y1: d, X: q.left + (a + c) / 2, Y: q.top + (b + d) / 2 }; }, id);

(async () => {
  const b = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  await ctx.route('http://localhost:8765/**', serve);
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS })); await ctx.route('https://www.googleapis.com/**', handle);
  await ctx.route('https://vision.googleapis.com/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ responses: [{ fullTextAnnotation: { text: 'Kunde Müller' } }] }) }));
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto('http://localhost:8765/?x=' + Date.now()); await p.waitForTimeout(800); await p.click('.welcome .gbtn'); await p.waitForTimeout(6000);
  await p.evaluate(() => document.querySelectorAll('.scrim').forEach((x) => x.remove()));

  // Vorlage vorhanden
  await p.evaluate(() => document.querySelector('.newfab').click()); await p.waitForTimeout(300);
  ok('Vorlage „Mindmap“ in der Auswahl', await p.locator('.scrim .pickgrid button:has-text("Mindmap")').count() === 1);
  await p.click('.scrim .pickgrid button:has-text("Mindmap")'); await p.waitForTimeout(1200);
  const root = await p.evaluate(() => { const pg = state.note.pages[0]; return { tpl: pg.tpl, root: mmItem(pg, 'r' + pg.id)?.id, bar: !!document.querySelector('.mmbar') }; });
  ok('Mindmap-Seite mit zentralem Thema und Leiste', root.tpl === 'mindmap' && root.root && root.bar, JSON.stringify(root));
  const RID = root.root;

  // ---- Tablet: Stift
  let R = await scr(p, RID);
  await ptr(p, 'pen', [[R.x, R.y]]); await p.waitForTimeout(100);
  ok('Stift-Tipp wählt Knoten', await p.evaluate(() => MMS.sel?.id) === RID);
  await ptr(p, 'pen', scribble(R.x - 50, R.y, 100)); await p.waitForTimeout(100);
  await ptr(p, 'pen', scribble(R.x + 55, R.y + 4, 70)); await p.waitForTimeout(100);
  const ink = await p.evaluate((id) => ({ n: mmItem(state.note.pages[0], id).ink.length, free: state.note.pages[0].items.filter((i) => i.t === 0).length, frozen: !!MMS.freeze }), RID);
  ok('Handschrift landet im Knoten (nicht frei)', ink.n === 2 && ink.free === 0 && ink.frozen, JSON.stringify(ink));
  await p.waitForTimeout(1800);
  R = await scr(p, RID);
  ok('Knoten wächst mit der Schrift', R.x1 - R.x0 > 200, Math.round(R.x1 - R.x0) + ' px');
  // + rechts antippen → Unterknoten, hineinschreiben
  await ptr(p, 'pen', [[R.x1 + 24, R.y]]); await p.waitForTimeout(150);
  const c1 = await p.evaluate(() => MMS.sel?.id);
  ok('„+“ legt Unterknoten an', c1 && c1 !== RID);
  let C = await scr(p, c1); await ptr(p, 'pen', scribble(C.x - 30, C.y, 60)); await p.waitForTimeout(1800);
  // weitere Knoten über Anfasser: links, darunter
  R = await scr(p, RID); await ptr(p, 'pen', [[R.x, R.y]]); await p.waitForTimeout(80); R = await scr(p, RID); await ptr(p, 'pen', [[R.x0 - 24, R.y]]); await p.waitForTimeout(100);
  const c2 = await p.evaluate(() => MMS.sel?.id); C = await scr(p, c2); await ptr(p, 'pen', scribble(C.x - 30, C.y, 60)); await p.waitForTimeout(1800);
  C = await scr(p, c1); await ptr(p, 'pen', [[C.x, C.y]]); await p.waitForTimeout(80); C = await scr(p, c1); await ptr(p, 'pen', [[C.x, C.y1 + 24]]); await p.waitForTimeout(100);
  const c3 = await p.evaluate(() => MMS.sel?.id);
  const lay = await p.evaluate(({ c1, c2, c3 }) => { const L = mmLayout(state.note.pages[0]); const g = (id) => L.nodes.get(id); return { s1: g(c1).dir, s2: g(c2).dir, sib: g(c3).par.id === g(c1).par.id, below: g(c3).py > g(c1).py }; }, { c1, c2, c3 });
  ok('Äste links/rechts, Geschwister darunter', lay.s1 === 1 && lay.s2 === -1 && lay.sib && lay.below, JSON.stringify(lay));
  // Unterknoten an c3, dann Ast c3 per Stift-Halten auf c2 ziehen (umhängen)
  await p.evaluate((id) => mmAdd(state.note.pages[0], id), c3); await p.waitForTimeout(100);
  C = await scr(p, c3); const T2 = await scr(p, c2);
  await p.evaluate(({ C, T2 }) => new Promise((res) => {
    const st = document.getElementById('stage'), r = st.getBoundingClientRect(), mk = (k, x, y) => new PointerEvent(k, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'pen', isPrimary: true, clientX: r.left + x, clientY: r.top + y, buttons: k === 'pointerup' ? 0 : 1, pressure: 0.5 });
    st.dispatchEvent(mk('pointerdown', C.x, C.y));
    setTimeout(() => { for (let i = 1; i <= 10; i++) st.dispatchEvent(mk('pointermove', C.x + (T2.x - C.x) * i / 10, C.y + (T2.y - C.y) * i / 10)); st.dispatchEvent(mk('pointerup', T2.x, T2.y)); res(); }, 600);
  }), { C, T2 }); await p.waitForTimeout(150);
  const re = await p.evaluate(({ c2, c3 }) => { const L = mmLayout(state.note.pages[0]); return { pa: mmItem(state.note.pages[0], c3).pa === c2, kids: L.nodes.get(c3).kids.length, free: state.note.pages[0].items.filter((i) => i.t === 0).length }; }, { c2, c3 });
  ok('Stift halten + ziehen hängt den ganzen Ast um', re.pa && re.kids === 1 && re.free === 0, JSON.stringify(re));
  await p.evaluate(() => undo()); await p.waitForTimeout(80);
  ok('Rückgängig nimmt das Umhängen zurück', await p.evaluate((c3) => mmItem(state.note.pages[0], c3).pa, c3) !== c2);
  // Symbol, Farbe, Notiz, Pfeil über die Leiste
  C = await scr(p, c1); await ptr(p, 'pen', [[C.x, C.y]]); await p.waitForTimeout(100);
  await p.click('.mmbar button[title="Symbol"]'); await p.click('#mmpop .mmsyms button:has-text("!")');
  await p.click('.mmbar button[title="Farbe"]'); await p.click('#mmpop .mmcols button[aria-label="Farbe #c42b1c"]');
  await p.click('.mmbar button[title="Pfeil"]'); C = await scr(p, c2); await ptr(p, 'pen', [[C.x, C.y]]); await p.waitForTimeout(100);
  const deco = await p.evaluate((c1) => { const pg = state.note.pages[0], n = mmItem(pg, c1); return { s: n.s, c: n.c, links: mmItems(pg).links.length }; }, c1);
  ok('Symbol, Farbe, Querpfeil', deco.s === 2 && deco.c === '#c42b1c' && deco.links === 1, JSON.stringify(deco));
  // Einklappen
  const c4 = await p.evaluate((c3) => mmAdd(state.note.pages[0], c3).id, c3); await p.evaluate((c3) => { MMS.sel = { pg: state.note.pages[0], id: c3 }; E.requestDraw(); }, c3); await p.waitForTimeout(80);
  await p.click('.mmbar button[title="Einklappen"]'); await p.waitForTimeout(80);
  const fold = await p.evaluate((c4) => mmLayout(state.note.pages[0]).nodes.get(c4).hidden, c4);
  ok('Ast einklappen', fold === true);
  await p.click('.mmbar button[title="Aufklappen"]');
  // Lupe
  C = await scr(p, c2); await ptr(p, 'pen', [[C.x, C.y]]); await p.click('.mmbar button[title="Mehr"]'); await p.waitForTimeout(150); await p.click('.mmmore button[title="Lupe"]'); await p.waitForTimeout(150);
  const lb = await p.locator('.mmlcv').boundingBox();
  await p.evaluate((lb) => { const cv = document.querySelector('.mmlcv'), mk = (k, x, y) => new PointerEvent(k, { bubbles: true, cancelable: true, pointerId: 91, pointerType: 'pen', clientX: lb.x + x, clientY: lb.y + y, buttons: k === 'pointerup' ? 0 : 1, pressure: 0.6 });
    cv.dispatchEvent(mk('pointerdown', 120, 150)); for (let i = 1; i < 30; i++) cv.dispatchEvent(mk('pointermove', 120 + i * 12, 150 + Math.sin(i / 2) * 30)); cv.dispatchEvent(mk('pointerup', 480, 150)); }, lb);
  const lupe = await p.evaluate((c2) => { const n = mmItem(state.note.pages[0], c2); return { n: n.ink.length, w: Math.round(n.ink[n.ink.length - 1].p.length) }; }, c2);
  await p.click('.mmlupe button:has-text("Fertig")');
  ok('Lupe schreibt in den Knoten', lupe.n === 2, JSON.stringify(lupe));
  await p.waitForTimeout(300);
  await p.screenshot({ path: 'mindmap-tablet.png' });

  // ---- PC: Maus und Tastatur
  await p.waitForTimeout(4200); // Maus direkt nach dem Stift gilt als Stift mit Taste (Radierer)
  R = await scr(p, RID); await p.mouse.click(R.X, R.Y); await p.waitForTimeout(80);
  await p.keyboard.press('Tab'); await p.waitForTimeout(80);
  ok('Tab öffnet Eingabe im neuen Unterknoten', await p.locator('.mmtext').count() === 1);
  await p.keyboard.type('Finanzierung'); await p.keyboard.press('Tab'); await p.keyboard.type('KfW 300 T€'); await p.keyboard.press('Enter'); await p.keyboard.type('Zinsbindung 15 J.'); await p.keyboard.press('Escape');
  const typed = await p.evaluate(() => [...mmItems(state.note.pages[0]).nodes.values()].filter((n) => n.tx).map((n) => n.tx));
  ok('Tippen, Tab, Enter; Escape verwirft leeren Knoten', typed.length === 2 && typed.includes('Finanzierung') && typed.includes('KfW 300 T€') && !(await p.evaluate(() => [...mmItems(state.note.pages[0]).nodes.values()].some((n) => n.pa && !n.tx && !n.ink.length && Date.now() - n.u < 3000))), JSON.stringify(typed));
  const kfw = await p.evaluate(() => [...mmItems(state.note.pages[0]).nodes.values()].find((n) => n.tx === 'KfW 300 T€').id);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); C = await scr(p, kfw); await p.mouse.dblclick(C.X, C.Y); await p.waitForTimeout(500);
  ok('Doppelklick öffnet Texteingabe', await p.locator('.mmtext').count() === 1);
  await p.keyboard.press('Escape');
  // Maus ziehen: Ast auf anderen Knoten
  C = await scr(p, kfw); const T1 = await scr(p, c1);
  await p.mouse.move(C.X, C.Y); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(C.X + (T1.X - C.X) * i / 8, C.Y + (T1.Y - C.Y) * i / 8); await p.mouse.up(); await p.waitForTimeout(80);
  ok('Maus zieht Knoten auf anderen Knoten', await p.evaluate(({ kfw, c1 }) => mmItem(state.note.pages[0], kfw).pa === c1, { kfw, c1 }));
  await p.keyboard.press('Delete'); await p.waitForTimeout(80);
  ok('Entf löscht Knoten', await p.evaluate((kfw) => !mmItem(state.note.pages[0], kfw), kfw));
  // Anordnung: Baum nach rechts
  await p.click('.mmbar button[title="Anordnung"]'); await p.click('#mmpop .mmopt:has-text("Baum nach rechts")'); await p.waitForTimeout(80);
  ok('Baum nach rechts: alle Äste rechts', await p.evaluate(() => { const L = mmLayout(state.note.pages[0]); return L.mode === 't' && L.list.filter((N) => N.lv === 1).every((N) => N.dir === 1); }));
  await p.click('.mmbar button[title="Anordnung"]'); await p.click('#mmpop .mmopt:has-text("Strahlenförmig")');

  // ---- Speichern, Kodierung, Zusammenführen, Suche
  const enc = await p.evaluate(() => { const pg = state.note.pages[0]; const a = pg.items.map(encodeItem), b2 = a.map(decodeItem).map(encodeItem); return { same: JSON.stringify(a) === JSON.stringify(b2), n: a.length, kinds: [...new Set(a.map((x) => x[0]))].join('') }; });
  ok('Kodieren/Dekodieren verlustfrei', enc.same, JSON.stringify(enc));
  const mg = await p.evaluate(() => {
    const pg = state.note.pages[0], base = pg.items.map(encodeItem), L = mmLayout(pg), kid = L.list.find((N) => N.lv === 1).n;
    const a = { ...kid, s: 1, u: kid.u + 1 }, b = { t: 4, id: 'zz', pa: kid.id, o: 9, u: Date.now(), p: [], ink: [] };
    const loc = base.map((x) => x === encodeItem(kid) ? encodeItem(a) : x), rem = [...base, encodeItem(b)];
    const m = merge3({ updated: 2, pages: [{ id: pg.id, items: loc }] }, { updated: 1, pages: [{ id: pg.id, items: rem }] }, { pages: [pg.id], items: { [pg.id]: base } });
    const its = m.pages[0].items.map(decodeItem); return { sym: its.find((i) => i.id === kid.id)?.s, zz: its.some((i) => i.id === 'zz'), dup: its.filter((i) => i.id === kid.id).length };
  });
  ok('Zusammenführen: Änderung hier + neuer Knoten dort', mg.sym === 1 && mg.zz && mg.dup === 1, JSON.stringify(mg));
  const ft = await p.evaluate(() => { const r = { pages: state.note.pages.map((pg) => ({ id: pg.id, items: pg.items.map(encodeItem) })) }; return { ft: fullText(r), ocr: Ocr.needs(r.pages[0]) }; });
  ok('Suche findet getippten Knotentext, Handschrift geht in die Texterkennung', ft.ft.includes('Finanzierung') && ft.ocr, ft.ft.slice(0, 60));
  // Gliederung (Handschrift über die nachgebaute Texterkennung)
  await p.evaluate(() => localStorage.setItem('imh:cloud', '1'));
  await p.click('.mmbar button[title="Gliederung"]'); await p.waitForTimeout(1500);
  const out = await p.inputValue('.mmout');
  ok('Gliederung als Text', /^Kunde Müller/.test(out) && out.includes('- Finanzierung'), JSON.stringify(out.split('\n').slice(0, 4)));
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 4000 }).catch(() => null), p.click('.scrim button:has-text("Word")')]);
  let docx = null; if (dl) { const f = await dl.path(), buf = fs.readFileSync(f); docx = { name: dl.suggestedFilename(), zip: buf.slice(0, 2).toString() === 'PK', doc: buf.includes('word/document.xml'), txt: buf.includes('Finanzierung') }; }
  ok('Gliederung als Word-Datei', docx && docx.name.endsWith('.docx') && docx.zip && docx.doc && docx.txt, JSON.stringify(docx));
  await p.evaluate(() => { window.open = (u) => { window._opened = u; return null; }; });
  await p.click('.scrim button:has-text("Google Doc")'); await p.waitForTimeout(1200);
  ok('Gliederung als Google Doc', /docs\.google\.com\/document\/d\//.test(await p.evaluate(() => window._opened || '')) && /öffnen/.test(await p.textContent('.scrim .phint')), await p.evaluate(() => window._opened || ''));
  await p.click('.scrim button:has-text("Schließen")');
  // Rahmen und Fazit
  const k1 = await p.evaluate(() => mmLayout(state.note.pages[0]).list.find((N) => N.lv === 1 && N.kids.length)?.id || mmLayout(state.note.pages[0]).list.find((N) => N.lv === 1).id);
  C = await scr(p, k1); await ptr(p, 'pen', [[C.x, C.y]]); await p.waitForTimeout(150);
  await p.click('.mmbar button[title="Mehr"]'); await p.waitForTimeout(150); await p.click('.mmmore button[title="Rahmen"]'); await p.waitForTimeout(150);
  await p.click('.mmbar button[title="Mehr"]'); await p.waitForTimeout(150); await p.click('.mmmore button[title="Fazit"]'); await p.waitForTimeout(150);
  await p.fill('#mmpop input', 'Passt so'); await p.press('#mmpop input', 'Enter'); await p.waitForTimeout(200);
  const bf = await p.evaluate((id) => { const pg = state.note.pages[0], n = mmItem(pg, id), N = mmLayout(pg).nodes.get(id), e = encodeItem(n); return { bd: n.bd, sm: n.sm, bdB: !!N.bdB, smB: !!N.smB, rt: JSON.stringify(decodeItem(e)) === JSON.stringify(decodeItem(encodeItem(decodeItem(e)))), ft: fullText({ pages: [{ items: pg.items.map(encodeItem) }] }).includes('Passt so') }; }, k1);
  ok('Rahmen und Fazit am Ast (gespeichert, gezeichnet, durchsuchbar)', bf.bd === 1 && bf.sm === 'Passt so' && bf.bdB && bf.smB && bf.rt && bf.ft, JSON.stringify(bf));
  await p.screenshot({ path: 'mindmap-rahmen.png' });
  await p.evaluate(() => undo()); await p.evaluate(() => undo()); await p.waitForTimeout(100);
  // Formen von Hand: Kreis → Knoten, Linie Knoten→Knoten → Pfeil, Linie ins Freie → Ast
  const cnt = () => p.evaluate(() => { const m = mmItems(state.note.pages[0]); return { n: m.nodes.size, l: m.links.length }; });
  let g0 = await cnt(); R = await scr(p, RID);
  const st = await p.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { w: r.width, h: r.height }; });
  // freie Stelle suchen
  const free = await p.evaluate(() => { const pg = state.note.pages[0], st = document.getElementById('stage').getBoundingClientRect(); for (let y = 140; y < st.height - 120; y += 30) for (let x = 120; x < st.width - 120; x += 30) { let hit = false; for (let dy = -60; dy <= 60 && !hit; dy += 20) for (let dx = -60; dx <= 60 && !hit; dx += 20) { const [px, py] = E.toPage(pg, x + dx, y + dy); if (window.mmNodeAt ? mmNodeAt(pg, px, py, 10) : false) hit = true; const q = document.elementFromPoint(st.left + x + dx, st.top + y + dy); if (q && q.closest('.mmbar,.menu')) hit = true; } if (!hit) return [x, y]; } return null; });
  const circ = []; for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2.05; circ.push([free[0] + Math.cos(a) * 40, free[1] + Math.sin(a) * 30]); }
  await ptr(p, 'pen', circ); await p.waitForTimeout(250); let g1 = await cnt();
  ok('Kreis gezeichnet → neuer Knoten', g1.n === g0.n + 1, JSON.stringify([g0, g1, free]));
  const kn = await p.evaluate(() => { const pg = state.note.pages[0], L = mmLayout(pg), m = mmItems(pg), ns = L.list.filter((N) => N.lv >= 1 && !N.hidden).map((N) => N.id);
    for (const a of ns) for (const b of ns) if (a !== b && !m.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) return [a, b]; return []; });
  const GA = await scr(p, kn[0]), GB = await scr(p, kn[1]); const line = []; for (let i = 0; i <= 16; i++) line.push([GA.x + (GB.x - GA.x) * i / 16, GA.y + (GB.y - GA.y) * i / 16]);
  await ptr(p, 'pen', line); await p.waitForTimeout(250); const c2b = await cnt();
  ok('Linie von Knoten zu Knoten → Querpfeil', c2b.l === g1.l + 1, JSON.stringify(c2b));
  const out2 = await p.evaluate((id) => { const pg = state.note.pages[0], st = document.getElementById('stage').getBoundingClientRect(), r = mmRect(pg, id), [cx, cy] = E.toScreen(pg, (r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
    for (let a = 0; a < 16; a++) { const ang = a / 16 * Math.PI * 2, pts = []; let ok = true; for (let i = 0; i <= 16; i++) { const x = cx + Math.cos(ang) * i * 11, y = cy + Math.sin(ang) * i * 11; pts.push([x, y]); if (x < 20 || y < 20 || x > st.width - 20 || y > st.height - 100) ok = false; if (i > 3) { const [px, py] = E.toPage(pg, x, y), N = mmNodeAt(pg, px, py, 12); if (N && N.id !== id) ok = false; } } if (ok) return pts; } return null; }, kn[0]);
  await ptr(p, 'pen', out2); await p.waitForTimeout(250); const g3 = await cnt();
  ok('Linie aus Knoten ins Freie → neuer Ast', g3.n === c2b.n + 1 && await p.evaluate((id) => mmItem(state.note.pages[0], MMS.sel.id)?.pa === id, kn[0]), JSON.stringify(g3));
  await p.screenshot({ path: 'mindmap-formen.png' });
  // PDF-Seite / Vorschau zeichnet ohne Fehler
  const thumb = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 600; paintPage(c.getContext('2d'), state.note.pages[0], 0.4); return c.toDataURL().length > 2000; });
  ok('Seite als Bild (PDF/Vorschau)', thumb);
  R = await scr(p, RID); await p.mouse.click(R.X, R.Y);
  await p.waitForTimeout(400); await p.screenshot({ path: 'mindmap-pc.png' });
  ok('keine Seitenfehler', !p.errs.length, p.errs.join(' | '));
  await b.close();
})();
