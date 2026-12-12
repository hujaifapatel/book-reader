'use strict';
/* The bookshelf: adding, sorting, collections, stats. */
const reader = $('#reader'), stage = $('#stage'), dlg = $('#dlg'), pop = $('#pop'), dock = $('#dock'), selbar = $('#selbar'), side = $('#side'), chat = $('#chat');
const phone = () => innerWidth < 700, SHELVES = { reading: 'Reading', want: 'Want to read', done: 'Finished' };
const mins = s => s < 60 ? 'under a minute' : s < 3570 ? Math.round(s / 60) + ' min' : Math.floor((s + 30) / 3600) + ' h ' + Math.floor((s + 30) % 3600 / 60) + ' min';
let B = null; // the open book

/* dialogs */
function openDlg(title, body, o = {}) {
  dlg.textContent = ''; dlg.className = o.wide ? 'wide' : '';
  if (!reader.hidden) dlg.dataset.t = S.theme; else delete dlg.dataset.t;
  dlg.append(el('div', { class: 'card' }, el('h2', { text: title }), ib('close', 'Close', () => dlg.close(), { class: 'ib x' }), body, o.acts && el('div', { class: 'acts' }, o.acts)));
  if (!dlg.open) dlg.showModal();
}
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
const btn = (t, f, c = 'ghost') => el('button', { type: 'button', class: 'btn ' + c, text: t, onclick: f });
const confirmDlg = (title, text, yes, f) => openDlg(title, el('p', { text }), { acts: [btn('Cancel', () => dlg.close()), btn(yes, () => { dlg.close(); f(); }, 'danger')] });

const CLOTH = [['#ffb7a8', '#43103a'], ['#2e6f8e', '#fff'], ['#f0c24b', '#3a1230'], ['#8f2f6f', '#ffe6f0'], ['#dfe7ee', '#24303c'], ['#b83a26', '#fff3e6'], ['#4a3f8f', '#efeaff'], ['#f2a0bd', '#3a0d2c']];
function cover(b) {
  const away = b.here ? '' : ' away';
  if (b.cover) return el('span', { class: 'cover' + away }, el('img', { src: b.cover, alt: '' }));
  const [bg, ink] = CLOTH[[...b.id].reduce((a, c) => a + c.charCodeAt(0), 0) % CLOTH.length];
  return el('span', { class: 'cover made' + away, style: `background:${bg};color:${ink}` }, el('b', { text: b.title }), el('span', { text: b.author || '' }));
}
const shelfOf = b => b.shelf || 'want';

function renderLib() {
  const all = Lib.list(), here = all.filter(b => b.here), hero = $('#hero');
  const read = here.filter(b => b.last && shelfOf(b) !== 'done').sort((a, b) => b.last - a.last)[0] || here.sort((a, b) => b.added - a.added)[0];
  hero.textContent = ''; $('#shelves').hidden = !all.length;
  if (!all.length) hero.append(emptyHero());
  else if (read) {
    const pct = Math.round((read.frac || 0) * 100), st = Lib.streak(), today = Lib.perDay()[dayKey()]?.sec || 0;
    hero.append(el('div', { class: 'now' }, cover(read), el('div', {}, el('h2', { text: read.title }), read.author && el('p', { text: read.author }),
      el('div', { class: 'bar' }, el('i', { style: `width:${pct}%` })), el('p', { text: read.last ? `${pct}% read` : 'Not started yet' }),
      el('div', { class: 'row' }, btn(read.last ? 'Continue reading' : 'Start reading', () => openBook(read.id), 'main'),
        el('span', { text: today >= S.goal * 60 ? `Daily goal reached${st > 1 ? `, ${st} days in a row` : ''}` : `${Math.floor(today / 60)} of ${S.goal} minutes today` })))));
  } else hero.append(el('div', { class: 'now' }, cover(all[0]), el('div', {}, el('h2', { text: 'Your books are on another device' }), el('p', { text: 'Your progress and notes are here. Add the same book files on this device to keep reading.' }), el('div', { class: 'row' }, btn('Add books', pickFiles, 'main')))));

  const tabs = $('#tabs'), defs = [['all', 'All'], ...Object.entries(SHELVES), ...S.shelves.map(x => [x, x])];
  for (const b of all) if (b.shelf && !defs.some(d => d[0] === b.shelf)) { S.shelves = [...S.shelves, b.shelf]; defs.push([b.shelf, b.shelf]); }
  if (!defs.some(d => d[0] === S.shelf)) S.shelf = 'all';
  tabs.textContent = '';
  for (const [k, t] of defs) tabs.append(el('button', { type: 'button', 'aria-pressed': String(S.shelf === k), text: `${t} ${k === 'all' ? all.length : all.filter(b => shelfOf(b) === k).length}`, onclick: () => { S.shelf = k; saveS(); renderLib(); } }));
  tabs.append(el('button', { type: 'button', text: '+ New collection', onclick: newShelf }));
  if (S.shelves.includes(S.shelf)) tabs.append(el('button', { type: 'button', text: 'Remove this collection', onclick: () => {
    const k = S.shelf;
    confirmDlg(`Remove “${k}”?`, 'The books stay in your library.', 'Remove', async () => { for (const b of all) if (b.shelf === k) { b.shelf = 'want'; await Lib.saveBook(b); } S.shelves = S.shelves.filter(x => x !== k); S.shelf = 'all'; saveS(); renderLib(); });
  } }));

  const q = $('#lib-q').value.trim().toLowerCase(), grid = $('#grid');
  const sorts = { recent: (a, b) => (b.last || b.added) - (a.last || a.added), added: (a, b) => b.added - a.added, title: (a, b) => a.title.localeCompare(b.title), author: (a, b) => (a.author || '￿').localeCompare(b.author || '￿'), progress: (a, b) => (b.frac || 0) - (a.frac || 0) };
  const list = all.filter(b => (S.shelf === 'all' || shelfOf(b) === S.shelf) && (!q || (b.title + ' ' + (b.author || '')).toLowerCase().includes(q))).sort(sorts[S.sort]);
  grid.textContent = '';
  for (const b of list) grid.append(el('article', { class: 'bk' },
    el('button', { type: 'button', class: 'open', 'aria-label': 'Open ' + b.title, onclick: () => openBook(b.id) }, cover(b)), el('div', { class: 'ledge' }),
    el('div', { class: 'meta' }, el('b', { text: b.title }), el('span', { text: !b.here ? 'Add its file to read here' : b.author || b.type.toUpperCase() })),
    el('div', { class: 'bar', title: Math.round((b.frac || 0) * 100) + '% read' }, el('i', { style: `width:${(b.frac || 0) * 100}%` })),
    ib('more', 'Options for ' + b.title, () => bookDlg(b))));
  if (!list.length && all.length) grid.append(el('p', { class: 'none', text: q ? 'No books match your search.' : 'No books in this collection yet. Use the … button on a book to move it here.' }));
  $('#store-note').textContent = !DB.persistent ? 'This browser is blocking storage, so books will be gone when you close this page.'
    : 'Books are stored only on this device, so keep your original files. ' + (/^sync/.test(Sync.state) ? 'Progress, bookmarks and notes sync privately to your account.' : 'Progress and notes are saved on this device.');
}

function emptyHero() {
  const d = el('div', { class: 'empty' }, el('div', {}, el('h2', { text: 'Put your first book on the shelf' }), el('p', { text: 'Add a PDF, EPUB or text file. Drop it anywhere on this page, or choose it from your device.' }), btn('Choose a book', pickFiles, 'main'), el('button', { type: 'button', class: 'link', text: 'Or open the short guide to this reader', onclick: addGuide })));
  const s = svg('svg', { viewBox: '0 0 600 420', preserveAspectRatio: 'xMidYMax slice', 'aria-hidden': 'true' }), R = (x, y, w, h, f, r = 0) => s.append(svg('rect', { x, y, width: w, height: h, fill: f, rx: r }));
  R(0, 0, 600, 420, '#ffb7a8'); s.append(svg('circle', { cx: 455, cy: 120, r: 82, fill: '#ffd9ce' })); R(0, 352, 600, 18, '#8f2f6f'); R(0, 370, 600, 50, '#43103a');
  for (const [x, w, h, c, b] of [[46, 44, 218, '#43103a', '#ff6a5b'], [92, 34, 190, '#2e6f8e', '#dfe7ee'], [128, 56, 246, '#c8452f', '#ffd9ce'], [186, 30, 204, '#f0c24b', '#43103a'], [218, 46, 228, '#8f2f6f', '#ffb7a8']]) { R(x, 352 - h, w, h, c, 3); R(x, 376 - h, w, 7, b); R(x, 312, w, 7, b); R(x + w - 7, 352 - h, 7, h, '#0002', 2); }
  const g = svg('g', { transform: 'rotate(-13 284 352) translate(26 0)' });
  g.append(svg('rect', { x: 284, y: 148, width: 40, height: 204, fill: '#4a3f8f', rx: 3 }), svg('rect', { x: 284, y: 172, width: 40, height: 7, fill: '#efeaff' }), svg('rect', { x: 284, y: 312, width: 40, height: 7, fill: '#efeaff' })); s.append(g);
  s.append(svg('path', { d: 'M372 330c28-16 62-16 90 4 28-20 62-20 92-4v22H372z', fill: '#43103a' }), svg('path', { d: 'M376 316c28-15 58-13 86 8v22c-28-18-58-18-86-6z', fill: '#fff' }), svg('path', { d: 'M550 316c-28-15-58-13-88 8v22c28-18 60-18 88-6z', fill: '#f7dfe7' }));
  d.append(s); return d;
}

function newShelf() {
  const i = el('input', { class: 'fld', id: 'shelf-name', maxlength: '30', placeholder: 'For example, Study' });
  const ok = () => { const n = i.value.trim(); if (!n) return i.focus(); if (!S.shelves.includes(n) && !Object.values(SHELVES).includes(n)) S.shelves = [...S.shelves, n]; S.shelf = n; saveS(); dlg.close(); renderLib(); };
  i.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
  openDlg('New collection', el('label', { text: 'Name' }, i), { acts: [btn('Cancel', () => dlg.close()), btn('Create', ok, 'main')] }); i.focus();
}
function bookDlg(b) {
  const t = el('input', { class: 'fld', id: 'bk-title', value: b.title }), a = el('input', { class: 'fld', id: 'bk-author', value: b.author || '' });
  const s = el('select', { class: 'fld', id: 'bk-shelf' }, [...Object.entries(SHELVES), ...S.shelves.map(x => [x, x])].map(([k, n]) => el('option', { value: k, text: n, selected: shelfOf(b) === k })));
  const save = async () => { b.title = t.value.trim() || b.title; b.author = a.value.trim(); b.shelf = s.value; await Lib.saveBook(b); dlg.close(); if (B) $('#r-name').textContent = b.title; else renderLib(); };
  const del = () => confirmDlg(`Delete “${b.title}”?`, `This removes the book and its bookmarks, highlights and notes${WEB ? '' : ' from all your devices'}. Your original file is not touched.`, 'Delete book', () => { if (B) closeBook(); removeBook(b); });
  openDlg('Book details', el('div', { class: 'form' }, el('label', { text: 'Title' }, t), el('label', { text: 'Author' }, a), el('label', { text: 'Collection' }, s),
    el('p', { class: 'hint', style: 'padding:0', text: `${b.type.toUpperCase()}, ${(b.size / 1048576).toFixed(1)} MB, added ${new Date(b.added).toLocaleDateString()}, ${Math.round((b.frac || 0) * 100)}% read` })), { acts: [btn('Delete', del, 'danger'), btn('Save', save, 'main')] });
}
async function removeBook(b) {
  for (const m of await DB.marksOf(b.id)) if (!m.del) await Lib.saveMark({ id: m.id, b: m.b, del: 1 });
  await DB.del('files', b.id); await DB.del('kv', 'chat:' + b.id);
  await Lib.saveBook({ id: b.id, del: 1, title: '', type: b.type }); renderLib(); toast('Book deleted.');
}

/* adding books */
const pickFiles = () => $('#file').click();
async function addFiles(files) {
  let last = null, n = 0;
  for (const f of files) {
    const t = el('div', { class: 'toast', text: 'Adding ' + f.name + '…' }); $('#toasts').append(t);
    try { last = await importFile(f); n++; } catch (e) { console.warn(e); toast(`${f.name}: ${e.name === 'QuotaExceededError' ? 'there is not enough storage space left on this device.' : e.message}`); } finally { t.remove(); }
  }
  renderLib();
  if (n === 1) toast(`“${last.title}” is on your shelf.`, 'Read now', () => openBook(last.id)); else if (n > 1) toast(n + ' books added.');
}
async function importFile(f) {
  const type = await sniff(f); if (!type) throw new Error('only PDF, EPUB and TXT files can be opened. Convert Kindle (MOBI, AZW) or Word files to EPUB or PDF first.');
  const id = await fileId(f), old = Lib.books.get(id); if (old && !old.del && old.here) return old;
  let meta, cov = null;
  if (type === 'pdf') { const p = await PdfBook.open(f, askPassword); meta = await p.meta(f.name); try { cov = (await p.thumb(1, 360)).toDataURL('image/jpeg', .82); } catch { /* drawn cover instead */ } p.close(); }
  else { const d = type === 'epub' ? await openEpub(f, f.name) : await openTxt(f, f.name); meta = d.meta; const u = await d.cover?.(); if (u) cov = await shrinkCover(u); await d.close?.(); }
  await DB.put('files', id, new Blob([await f.arrayBuffer()], { type: f.type }));
  const known = old && !old.del ? old : meta, b = { shelf: 'want', frac: 0, loc: null, last: 0, added: Date.now(), ...known, id, type, size: f.size, name: f.name, cover: cov, here: true };
  await Lib.saveBook(b); return b;
}
function askPassword(wrong) {
  return new Promise(ok => {
    const i = el('input', { class: 'fld', type: 'password', id: 'pdf-pass', autocomplete: 'off' }); let v = null; const go = () => { v = i.value; dlg.close(); };
    i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    openDlg('This PDF has a password', el('label', { text: wrong ? 'That password didn’t work. Try again' : 'Password' }, i), { acts: [btn('Open', go, 'main')] }); i.focus();
    dlg.addEventListener('close', () => ok(v), { once: true });
  });
}
const GUIDE = `Chapter 1. Finding your way

Turn pages with the arrow keys, the space bar, a swipe, or the arrows at the sides of the page. Drag the bar at the bottom to move quickly through a book, or press the page number to jump to an exact page.

The contents button opens chapters, page pictures for PDFs, your bookmarks and all your notes. Your place is saved as you read, so a book always opens where you left it.

Chapter 2. Making the page comfortable

Use the plus and minus buttons, Ctrl with the mouse wheel, or a pinch to zoom. In PDFs the whole page grows. In EPUB and text books the letters grow and the page rearranges itself to fit.

The Aa button holds the themes, brightness, warm light, font, spacing and margins. The layout button switches between one page, two pages and scrolling, and chooses how pages turn. For PDFs it can also trim white margins, or switch to text mode, where the words reflow like an EPUB.

Chapter 3. ${WEB ? 'Marking and looking up' : 'Marking and asking'}

Select any words to highlight them, add a note, hear them, look up the meaning, ${WEB ? 'or translate them' : 'translate them or have them explained'}. Press a highlight to change it. The pen draws on the page and the eraser removes strokes.

${WEB ? 'Meaning and Translate open Google in a new tab and send it the words you selected. Your books stay on your device.' : 'The speech bubble opens a conversation about the book. It can summarise the chapter you are in, or answer questions and show you where the answer is.'}

Chapter 4. Staying with it

Press More for hands-free scrolling, the focus ruler and the list of keyboard shortcuts. Reading stats on your shelf keep your daily goal, your streak and your last two weeks.`;
const GUIDE_NAME = 'Guide to this reader.txt';
/* The guide is part of the app, so a device that only received its entry by sync can fill in the text itself. */
async function restoreGuide() {
  for (const b of Lib.list()) if (!b.here && b.name === GUIDE_NAME) { await DB.put('files', b.id, new Blob([GUIDE], { type: 'text/plain' })); b.here = true; await DB.put('books', b.id, b); }
}
async function addGuide() { const b = await importFile(new File([GUIDE], GUIDE_NAME, { type: 'text/plain' })); renderLib(); openBook(b.id); }

/* stats */
function statsDlg() {
  tick(); flushTime();
  const m = Lib.perDay(), days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return { d, sec: m[dayKey(d)]?.sec || 0 }; });
  const top = Math.max(S.goal * 60, ...days.map(d => d.sec)), total = Object.values(m).reduce((a, d) => a + d.sec, 0), st = Lib.streak(), num = (v, l) => el('div', {}, el('b', { text: String(v) }), l);
  openDlg('Reading stats', el('div', { class: 'form', style: 'gap:22px' },
    el('div', { class: 'stats' }, num(Math.floor(days[13].sec / 60), `of ${S.goal} minutes today`), num(st, st === 1 ? 'day in a row' : 'days in a row'), num(total >= 3600 ? (total / 3600).toFixed(1) : Math.floor(total / 60), total >= 3600 ? 'hours in total' : 'minutes in total'), num(Lib.list().filter(b => shelfOf(b) === 'done').length, 'books finished'), num(S.wpm, 'words per minute')),
    el('div', {}, el('p', { text: 'Minutes read in the last two weeks', style: 'font-weight:600;margin-bottom:10px' }), el('div', { class: 'week' }, days.map(x => el('div', { class: x.sec >= S.goal * 60 ? 'hit' : '', title: `${x.d.toLocaleDateString()}: ${Math.round(x.sec / 60)} min` }, x.sec >= 30 ? String(Math.round(x.sec / 60)) : '', el('i', { style: `height:${x.sec / top * 70}%` }), String(x.d.getDate()))))),
    slide('goal', 'Daily goal', 5, 120, 5, S.goal, v => v + ' min', v => { S.goal = v; })), { wide: true });
  dlg.addEventListener('close', () => { if (!B) renderLib(); }, { once: true });
}
