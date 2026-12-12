'use strict';
/* The reading screen: opening, moving, zoom, look, toolbar, ruler, automatic scrolling. */
let openSeq = 0;
const flow = () => B && (B.textMode || !B.pdf);
function setBusy(msg, p) { const l = $('#loading'); l.hidden = !msg; if (msg) { $('p', l).textContent = msg; const g = $('progress', l); if (p == null) g.removeAttribute('value'); else g.value = p; } }

async function openBook(id) {
  const book = Lib.books.get(id); if (!book) return;
  if (!book.here) {
    openDlg('This book’s file isn’t here yet', el('p', { text: `“${book.title}” was added in another app or browser. Book files stay where you add them; only your place and notes sync. Choose the same file (${book.name}) once here, and it will open where you left off.` }), { acts: [btn('Cancel', () => dlg.close()), btn('Choose file', () => { dlg.close(); pickFiles(); }, 'main')] }); return;
  }
  const seq = ++openSeq;
  $('#library').hidden = true; reader.hidden = false; reader.classList.remove('bare'); $('#r-name').textContent = book.title; $('#r-ch').textContent = ''; $('#r-tools').textContent = ''; theme(); setBusy('Opening your book…');
  try {
    const blob = await DB.get('files', id); if (!blob) throw new Error('This book’s file is no longer stored on this device. Add it again to keep reading.');
    const nb = { book, type: book.type, marks: (await DB.marksOf(id)).filter(m => !m.del), undo: [], textMode: false };
    if (book.type === 'pdf') { nb.pdf = await PdfBook.open(blob, askPassword); nb.toc = await nb.pdf.toc(); }
    else { nb.doc = book.type === 'epub' ? await openEpub(blob, book.name, p => setBusy('Opening your book…', p)) : await openTxt(blob, book.name); nb.toc = nb.doc.toc; }
    if (seq !== openSeq) { nb.pdf?.close(); nb.doc?.close?.(); return; }
    B = nb;
    if (book.textMode && nb.pdf) { try { nb.doc = await nb.pdf.toFlow(p => setBusy('Preparing text mode…', p), () => B === nb); nb.textMode = !!nb.doc; } catch { /* stay on pages */ } if (B !== nb) return; }
    await mount(book.loc || (nb.pdf ? { p: 1 } : { ch: 0, off: 0 })); if (B !== nb) return; setBusy(null);
    book.last = Date.now(); if (shelfOf(book) === 'want') book.shelf = 'reading'; await Lib.saveBook(book);
    Sync.openBook(id); DB.get('kv', 'chat:' + id).then(c => { if (B === nb) { B.chat = c || []; if (!chat.hidden) renderChat(); } }); countText(nb);
  } catch (e) { console.error(e); if (seq === openSeq) { closeBook(); toast(e.message); } }
}
async function mount(loc) {
  const nb = B; nb.view?.destroy();
  const hooks = { move: () => { if (B === nb) moved(); }, ink: addInk, unink: id => dropMark(id, true), link: l => jump(l) };
  nb.view = flow() ? new FlowView(stage, nb.doc, { mode: S.flowMode || (innerWidth > 1150 ? 'spread' : 'single') }, hooks)
    : new PageView(stage, nb.pdf, { mode: S.pdfMode || (phone() ? 'scroll' : 'single'), fit: S.pdfFit || (phone() ? 'width' : 'page'), scale: S.pdfScale, crop: nb.book.crop || null }, hooks);
  nb.view.marks = nb.marks; reader.classList.toggle('scrolling', nb.view.mode === 'scroll'); tools();
  await nb.view.goto(loc); if (B !== nb) return; nb.view.root.focus({ preventScroll: true }); moved();
}
function closeBook() {
  $('#toasts').textContent = '';
  openSeq++; stopSay(); stopAuto(true); setTool(null); closePop(); hideSel(); hideDock(); talk(false); side.hidden = true; tab = null; reader.classList.remove('side', 'talk', 'bare');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (B) { saveLoc.cancel(); if (B.view) saveNow(); tick(); flushTime(); B.view?.destroy(); B.pdf?.close(); B.doc?.close?.(); B = null; }
  Sync.closeBook(); setBusy(null); reader.hidden = true; $('#library').hidden = false; renderLib();
}
async function countText(nb) { // average letters per page, for "time left" in PDFs
  if (!nb.pdf || nb.book.cpp != null) return; let t = 0, n = 0; const st = Math.max(1, Math.floor(nb.pdf.n / 24));
  try { for (let p = 1; p <= nb.pdf.n && B === nb; p += st) { t += (await nb.pdf.lines(p)).reduce((a, l) => a + l.t.length, 0); n++; await wait(5); } } catch { return; }
  if (B === nb) { nb.book.cpp = Math.round(t / n); moved(); }
}

/* position, page numbers, time left */
const PG = 1500; // letters in one counted page of an EPUB or text book
const gl = l => B.doc.chapters[l.ch].start + (l.off || 0);
function pos() { const v = B.view, l = v.loc(); return flow() && !B.pdf ? { cur: Math.floor(v.global() / PG) + 1, total: Math.ceil(B.doc.total / PG), l } : { cur: l.p, total: B.pdf.n, l }; }
const entryPos = t => flow() ? gl(t) : t.p;
function chapterNow() {
  const at = flow() ? B.view.global() : B.view.rowOf(B.view.p).at(-1), T = flow() ? B.doc.toc : B.toc; let i = -1, best = -1, end = flow() ? B.doc.total : B.pdf.n + 1;
  T.forEach((t, k) => { const p = entryPos(t); if (p <= at && p >= best) { best = p; i = k; } else if (p > at && p < end) end = p; });
  return { i, t: T[i], end, at };
}
let seeking = false;
function moved() {
  if (!B?.view) return; const v = B.view, f = B.frac = v.frac(), p = pos(), c = chapterNow(), seek = $('#seek');
  $('#r-page').textContent = `Page ${p.cur} of ${p.total}`; $('#r-pct').textContent = Math.round(f * 100) + '%'; $('#r-ch').textContent = c.t?.title || B.book.author || '';
  if (!seeking) seek.value = flow() ? v.global() / B.doc.total * 1000 : B.pdf.n > 1 ? (v.p - 1) / (B.pdf.n - 1) * 1000 : 0;
  const cpm = S.wpm * 5.8, cpp = B.book.cpp, time = n => mins(n / cpm * 60), rest = flow() ? B.doc.total - v.global() : cpp && (B.pdf.n - p.cur + 1) * cpp, chap = flow() ? c.end - c.at : cpp && (c.end - c.at) * cpp;
  $('#r-left').textContent = f >= 1 ? 'Last page' : !rest || (!flow() && cpp < 80) ? '' : phone() || !c.t ? time(rest) + ' left' : `${time(chap)} left in chapter, ${time(rest)} in book`;
  const z = $('#z-pct'); if (z) z.textContent = v.zoomLabel(); $('#t-mark')?.setAttribute('aria-pressed', String(!!markHere()));
  pace(p); if (!side.hidden) sideOn(); saveLoc();
}
let lastPos = null; // learns reading speed from steady forward reading
function pace(p) {
  const g = flow() ? B.view.global() : p.cur * (B.book.cpp || 0), now = Date.now(), key = B.book.id + !!flow();
  if (lastPos?.key === key) {
    const d = g - lastPos.g, t = (now - lastPos.t) / 1000; if (!d) return; if (d > 0) B.turned = (B.turned || 0) + 1;
    if (d > 250 && d < 9000 && t > 6) { const w = d / 5.8 / (t / 60); if (w > 70 && w < 650) { S.wpm = Math.round(S.wpm * .85 + w * .15); saveS(); } }
  }
  lastPos = { key, g, t: now };
}
function saveNow() {
  const b = B.book, loc = B.view.loc(), frac = +(B.frac || 0).toFixed(4); if (JSON.stringify(loc) === JSON.stringify(b.loc) && frac === b.frac) return;
  b.loc = loc; b.frac = frac; b.last = b.u = Date.now(); if (frac >= 1 && shelfOf(b) === 'reading') b.shelf = 'done';
  Lib.books.set(b.id, b); DB.put('books', b.id, b).catch(() => {}); Sync.push(Sync.bookPath(b.id), Sync.bookBody(b), 8000);
}
const saveLoc = debounce(() => B?.view && saveNow(), 900);

async function jump(l) { const from = B.view.loc(); await B.view.goto(l, true); if (phone()) panel(null); toast('Moved.', 'Go back', () => B?.view.goto(from, true)); }
const go = d => B?.view?.turn(d).then(ok => { if (!ok && d > 0) toast('You’ve reached the end of the book.'); });
function goPageDlg() {
  const p = pos(), i = el('input', { class: 'fld', type: 'number', id: 'goto', min: '1', max: String(p.total), value: String(p.cur) });
  const ok = () => { const n = clamp(Math.round(+i.value) || 1, 1, p.total); dlg.close(); jump(flow() && !B.pdf ? B.view.at((n - 1) * PG) : { p: n }); };
  i.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); }); openDlg('Go to page', el('label', { text: `Page number, 1 to ${p.total}` }, i), { acts: [btn('Go', ok, 'main')] }); i.select();
}
const seekGo = debounce(v => { if (B?.view) B.view.goto(flow() ? B.view.at(v / 1000 * (B.doc.total - 1)) : { p: 1 + Math.round(v / 1000 * (B.pdf.n - 1)) }); }, 90);
$('#seek').addEventListener('input', e => { seeking = true; seekGo(+e.target.value); });
$('#seek').addEventListener('change', () => { seeking = false; });
$('#r-page').onclick = goPageDlg;

/* zoom */
const flowZoom = debounce(() => { if (flow()) B.view.restyle(); }, 120);
function zoom(dir) {
  if (!B?.view) return;
  if (flow()) { S.size = clamp(S.size + dir * (S.size > 26 ? 2 : 1), 12, 52); saveS(); flowZoom(); $('#z-pct').textContent = B.view.zoomLabel(); } else setZoom(B.view.scale * (dir > 0 ? 1.15 : 1 / 1.15));
}
function setZoom(s, x, y) { B.view.zoomTo(s, x, y); S.pdfFit = 'custom'; S.pdfScale = B.view.scale; saveS(); $('#z-pct').textContent = B.view.zoomLabel(); }
function setFit(f) { S.pdfFit = f; saveS(); B.view.setFit(f); }
function zoomReset() { if (flow()) { S.size = 19; saveS(); B.view.restyle(); } else setFit(B.view.mode === 'scroll' ? 'width' : 'page'); }

let wheelAcc = 0, wheelT = 0;
stage.addEventListener('wheel', e => {
  if (!B?.view) return;
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    if (flow()) { wheelAcc += e.deltaY; if (Math.abs(wheelAcc) > 40) { zoom(wheelAcc < 0 ? 1 : -1); wheelAcc = 0; } } else setZoom(B.view.scale * Math.exp(-clamp(e.deltaY, -120, 120) * .0022), e.clientX, e.clientY);
    return;
  }
  if (B.view.mode === 'scroll') return;
  const r = B.view.root, d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX, now = Date.now();
  if (!flow() && (d > 0 ? r.scrollTop + r.clientHeight < r.scrollHeight - 2 : r.scrollTop > 2)) { wheelT = now + 250; return; }
  if (now < wheelT) return; wheelAcc += d;
  if (Math.abs(wheelAcc) > 50) { wheelT = now + 420; const k = Math.sign(wheelAcc); wheelAcc = 0; go(k); }
}, { passive: false });

/* touch: pinch to zoom, swipe to turn */
let touch = null; const spreadOf = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
stage.addEventListener('touchstart', e => {
  if (!B?.view || B.view.tool) return;
  if (e.touches.length === 2) touch = { pinch: spreadOf(e.touches), s: flow() ? S.size : B.view.scale }; else if (e.touches.length === 1) touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
}, { passive: true });
stage.addEventListener('touchmove', e => {
  if (!touch?.pinch || e.touches.length !== 2) return; e.preventDefault(); const [a, b] = e.touches, k = spreadOf(e.touches) / touch.pinch;
  if (flow()) { const n = clamp(Math.round(touch.s * k), 12, 52); if (n !== S.size) { S.size = n; saveS(); flowZoom(); } } else setZoom(touch.s * k, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
}, { passive: false });
stage.addEventListener('touchend', e => {
  const t = touch; touch = null; if (!t || t.pinch || !B?.view || B.view.mode === 'scroll' || !getSelection().isCollapsed) return;
  const c = e.changedTouches[0], dx = c.clientX - t.x, r = B.view.root;
  if (Date.now() - t.t < 600 && Math.abs(dx) > 50 && Math.abs(dx) > 1.6 * Math.abs(c.clientY - t.y) && (flow() || r.scrollWidth <= r.clientWidth + 4)) go(dx < 0 ? 1 : -1);
});

/* look */
function theme() {
  S.theme ||= matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  for (const n of [reader, pop, dock, selbar]) n.dataset.t = S.theme;
  $('#dim').style.opacity = (100 - S.bright) / 100 * .75; $('#warm').style.opacity = S.warm / 100 * .55; $('#ruler').hidden = !S.ruler; $('#ruler b').style.height = S.rulerH + 'px';
}
function tools() {
  const t = $('#r-tools'), T = (i, l, f, o) => ib(i, l, f, o), sep = () => el('span', { class: 'sep' }); t.textContent = '';
  t.append(T('list', 'Contents, bookmarks and notes', () => panel('toc')), T('search', 'Search in book', () => panel('find')), T('mark', 'Bookmark this page', toggleMark, { id: 't-mark', 'aria-pressed': 'false' }), sep(),
    T('minus', 'Zoom out', () => zoom(-1)), el('button', { type: 'button', class: 'pct', id: 'z-pct', title: 'Reset zoom', onclick: zoomReset, text: B?.view?.zoomLabel() || '100%' }), T('plus', 'Zoom in', () => zoom(1)), sep(),
    T('view', 'Page layout', e => openPop(e.currentTarget, viewPop())), el('button', { type: 'button', class: 'ib aa', 'aria-label': 'Themes and text', title: 'Themes and text', text: 'Aa', onclick: e => openPop(e.currentTarget, lookPop()) }), sep(),
    T('sound', 'Read aloud', toggleSay), T('pen', 'Draw on the page', () => setTool(B.view.tool ? null : 'pen'), { id: 't-pen', 'aria-pressed': 'false' }), ...(WEB ? [] : [T('ask', 'Ask Claude about this book', () => talk())]), T('full', 'Full screen', fullscreen), T('more', 'More', e => openPop(e.currentTarget, morePop(), 'menu')));
}
function openPop(at, body, cls = '') {
  if (!pop.hidden && pop.at === at) return closePop(); pop.className = cls; pop.textContent = ''; pop.append(...body.filter(Boolean)); pop.hidden = false; pop.at = at;
  const r = at.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8) + 'px'; pop.style.top = (r.bottom + h + 10 < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
}
function closePop() { pop.hidden = true; pop.at = null; }
document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !pop.at?.contains(e.target)) closePop(); });
const press = e => { const me = e.currentTarget; $$('button', me.parentElement).forEach(b => b.setAttribute('aria-pressed', String(b === me))); };
const seg = (title, opts, cur, f) => el('div', {}, el('h3', { text: title }), el('div', { class: 'seg' }, opts.map(([k, t]) => el('button', { type: 'button', text: t, 'aria-pressed': String(cur === k), onclick: e => { press(e); f(k); } }))));
const slide = (id, label, min, max, step, val, fmt, f) => { const o = el('output', { text: fmt(val) }); return el('label', { class: 'sl' }, el('span', { text: label }), el('input', { type: 'range', id, min: String(min), max: String(max), step: String(step), value: String(val), oninput: e => { o.textContent = fmt(+e.target.value); f(+e.target.value); saveS(); } }), o); };
const check = (id, label, small, on, f) => el('label', { class: 'tg' }, el('span', { text: label }, small && el('small', { text: small })), el('input', { type: 'checkbox', id, checked: !!on, onchange: e => f(e.target.checked, e.target) }));

async function setMode(m, keep) { if (!keep) { S[flow() ? 'flowMode' : 'pdfMode'] = m; saveS(); } reader.classList.toggle('scrolling', m === 'scroll'); if (!flow() && m === 'scroll' && B.view.fit === 'page') B.view.fit = 'width'; else if (!flow() && m !== 'scroll' && B.view.fit === 'width' && S.pdfFit === 'page') B.view.fit = 'page'; await B.view.setMode(m); moved(); }
async function cropMargins(on, box) {
  if (on) { box.disabled = true; const c = await B.pdf.crop(); box.disabled = false; if (!c || c.w * c.h > .97) { box.checked = false; toast('These pages have no wide margins to trim.'); return; } B.book.crop = c; } else B.book.crop = null;
  B.view.setCrop?.(B.book.crop); Lib.saveBook(B.book);
}
function viewPop() {
  const v = B.view; return [seg('Layout', [['single', 'One page'], ['spread', 'Two pages'], ['scroll', 'Scroll']], v.mode, m => setMode(m)), !flow() && seg('Fit', [['width', 'Width'], ['page', 'Whole page']], v.fit, setFit),
    seg('Page turn', [['none', 'None'], ['slide', 'Slide'], ['flip', 'Flip']], S.turn, k => { S.turn = k; saveS(); }), !flow() && check('crop', 'Trim white margins', 'Makes the text larger', v.crop, cropMargins), B.pdf && check('textmode', 'Text mode', 'Reflows this PDF like an EPUB', B.textMode, textMode)];
}
async function textMode(on) {
  closePop(); const nb = B, p = B.view.loc().p; stopSay(); stopAuto(true); setTool(null);
  if (on) { setBusy('Preparing text mode…', 0); try { nb.doc = await nb.pdf.toFlow(x => setBusy('Preparing text mode…', x), () => B === nb); } catch (e) { setBusy(null); toast(e.message); return; } if (B !== nb) return; }
  B.textMode = B.book.textMode = on; await mount({ p }); setBusy(null); if (!side.hidden) renderSide(); Lib.saveBook(B.book);
}
const PAPERS = [['light', 'Light', '#fff', '#211a20'], ['sepia', 'Sepia', '#f3e4c8', '#43311f'], ['dark', 'Dark', '#25212a', '#ddd5dc'], ['black', 'Black', '#000', '#bdb6bb']];
function lookPop() {
  const font = async e => { S.font = e.target.value; saveS(); try { await document.fonts.load('18px ' + FONTS[S.font].split(',')[0]); } catch { /* fallback font */ } if (flow()) B.view.restyle(); };
  return [el('div', { class: 'sw' }, PAPERS.map(([k, n, bg, c]) => el('button', { type: 'button', text: n, style: `background:${bg};color:${c}`, 'aria-pressed': String(S.theme === k), onclick: e => { S.theme = k; saveS(); theme(); press(e); } }))),
    el('div', {}, slide('bright', 'Brightness', 20, 100, 1, S.bright, v => v + '%', v => { S.bright = v; theme(); }), slide('warm-l', 'Warm light', 0, 100, 1, S.warm, v => v + '%', v => { S.warm = v; theme(); })),
    flow() ? el('div', {}, el('label', { class: 'sl two' }, el('span', { text: 'Font' }), el('select', { class: 'fld', id: 'font', onchange: font }, Object.keys(FONTS).map(f => el('option', { text: f, value: f, selected: f === S.font })))),
      slide('size', 'Text size', 12, 52, 1, S.size, String, v => { S.size = v; flowZoom(); }), slide('lead', 'Line spacing', 1.2, 2.4, .1, S.lead, v => v.toFixed(1), v => { S.lead = v; flowZoom(); }),
      slide('margins', 'Margins', 0, 34, 1, 56 - S.width, v => v < 12 ? 'Slim' : v < 25 ? 'Normal' : 'Wide', v => { S.width = 56 - v; flowZoom(); }), check('just', 'Even edges', null, S.justify, on => { S.justify = on; saveS(); flowZoom(); }))
      : el('p', { class: 'hint', style: 'padding:0', text: 'To change the font and spacing of a PDF, turn on Text mode in the layout menu.' })];
}
function morePop() {
  const it = (i, t, k, f) => el('button', { type: 'button', class: 'item', onclick: () => { closePop(); f(); } }, icon(i), el('span', { text: t }), k && el('kbd', { text: k }));
  return [it('scroll', auto ? 'Stop automatic scrolling' : 'Automatic scrolling', 'A', toggleAuto), it('ruler', S.ruler ? 'Hide focus ruler' : 'Focus ruler', 'R', toggleRuler), it('goto', 'Go to page', 'G', goPageDlg), it('notes', 'Notes and highlights', 'N', () => panel('notes')), it('save', 'Export notes', '', exportNotes), it('edit', 'Book details', '', () => bookDlg(B.book)), it('chart', 'Reading stats', '', statsDlg), it('key', 'Keyboard shortcuts', '?', keysDlg)];
}
const KEYS = [['← →, Space', 'Turn the page'], ['+  −  0', 'Zoom in, zoom out, reset'], ['Ctrl F', 'Search in the book'], ['T', 'Contents'], ['N', 'Notes and highlights'], ['B', 'Bookmark this page'], ['G', 'Go to page'], ['1  2  3', 'One page, two pages, scroll'], ['F', 'Full screen'], ['H', 'Hide or show the toolbars'], ['L', 'Read aloud'], ['A', 'Automatic scrolling'], ['R', 'Focus ruler'], ['D', 'Draw'], ...(WEB ? [] : [['C', 'Ask Claude']]), ['Esc', 'Close what is open']];
const keysDlg = () => openDlg('Keyboard shortcuts', el('dl', { class: 'keys' }, KEYS.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])));
function bare(on) { reader.classList.toggle('bare', on); closePop(); }
async function fullscreen() {
  if (document.fullscreenElement) { document.exitFullscreen(); return; } if (reader.classList.contains('bare')) return bare(false);
  bare(true); toast('Press Esc, or click the middle of the page, to bring the toolbars back.'); try { await document.documentElement.requestFullscreen(); } catch { /* toolbars still hide */ }
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) bare(false); });
let stageBox = '';
const refit = debounce(() => { const k = stage.clientWidth + 'x' + stage.clientHeight; if (B?.view && !reader.hidden && stage.clientWidth && k !== stageBox) { stageBox = k; B.view.resize(); } }, 120);
const stageRO = new ResizeObserver(refit); stageRO.observe(stage);

/* small floating control bar, shared by the ruler, scrolling, voice and pen */
function showDock(kind, ...kids) { dock.kind = kind; dock.textContent = ''; dock.append(...kids.filter(Boolean)); dock.hidden = false; }
function hideDock(kind) { if (!kind || dock.kind === kind) { dock.hidden = true; dock.kind = null; } }

/* focus ruler */
function toggleRuler() {
  S.ruler = !S.ruler; saveS(); theme(); if (!S.ruler) return hideDock('ruler'); rulerAt(innerHeight / 2);
  showDock('ruler', el('span', { class: 'lbl', text: 'Ruler height' }), el('input', { type: 'range', id: 'ruler-h', min: '28', max: '220', value: String(S.rulerH), 'aria-label': 'Ruler height', oninput: e => { S.rulerH = +e.target.value; saveS(); theme(); } }), ib('check', 'Done', () => hideDock()));
}
function rulerAt(y) { $('#ruler i').style.height = Math.max(0, y - stage.getBoundingClientRect().top - S.rulerH / 2) + 'px'; }
for (const t of ['pointermove', 'pointerdown']) stage.addEventListener(t, e => { if (S.ruler) rulerAt(e.clientY); });

/* automatic scrolling */
let auto = null;
async function toggleAuto() {
  if (auto) return stopAuto(); stopSay(); setTool(null); const back = B.view.mode, me = auto = { back, t: 0, rem: 0, on: true }; if (back !== 'scroll') await setMode('scroll', true); if (auto !== me) return;
  dockAuto(); me.raf = requestAnimationFrame(autoStep);
}
function autoStep(t) {
  if (!auto || !B?.view) return; const dt = auto.t ? Math.min(100, t - auto.t) : 0, r = B.view.root; auto.t = t;
  if (auto.on) { auto.rem += S.speed * dt / 1000; const n = Math.floor(auto.rem); if (n) { auto.rem -= n; r.scrollTop += n; active(); } if (r.scrollTop + r.clientHeight >= r.scrollHeight - 2 && B.view.frac() >= 1) return stopAuto(); }
  auto.raf = requestAnimationFrame(autoStep);
}
function dockAuto() { showDock('auto', ib(auto.on ? 'pause' : 'play', auto.on ? 'Pause' : 'Continue', () => { auto.on = !auto.on; dockAuto(); }), el('span', { class: 'lbl', text: 'Speed' }), el('input', { type: 'range', id: 'spd', min: '8', max: '220', value: String(S.speed), 'aria-label': 'Scrolling speed', oninput: e => { S.speed = +e.target.value; saveS(); } }), ib('close', 'Stop', () => stopAuto())); }
function stopAuto(quiet) { if (!auto) return; cancelAnimationFrame(auto.raf); const b = auto.back; auto = null; hideDock('auto'); if (!quiet && B?.view && b !== 'scroll') setMode(b, true); }
