'use strict';
/* Bookmarks, highlights, notes, drawing, side panel, search. */
const whereNow = () => { const l = B.view.loc(); return B.pdf ? { p: l.p } : { ch: l.ch, s: l.off }; };
const markPos = m => B.pdf ? m.p * 1e7 + (m.s || Math.round((m.rects?.[0]?.[2] || 0) * 1e5)) : gl({ ch: m.ch, off: m.s });
const markLoc = m => flow() && m.ch != null ? { ch: m.ch, off: m.s } : { p: m.p };
const pageName = m => 'Page ' + (B.pdf ? m.p : Math.floor(gl({ ch: m.ch, off: m.s || 0 }) / PG) + 1);
async function putMark(m, quiet) {
  const i = B.marks.findIndex(x => x.id === m.id); if (i < 0) B.marks.push(m); else B.marks[i] = m;
  B.view.marks = B.marks; if (!quiet) await B.view.setMarks(B.marks); await Lib.saveMark(m); if (!side.hidden) renderSide(); moved();
}
async function dropMark(id, quiet) {
  const m = B.marks.find(x => x.id === id); if (!m) return; B.marks = B.marks.filter(x => x.id !== id); B.undo = B.undo.filter(x => x !== id);
  B.view.marks = B.marks; if (!quiet) await B.view.setMarks(B.marks); await Lib.saveMark({ id, b: m.b, del: 1 }); if (!side.hidden) renderSide(); moved();
}
function markHere() {
  const v = B?.view, L = B?.marks.filter(m => m.k === 'bm'); if (!v || !L.length) return null;
  if (B.pdf) { const ps = flow() ? [v.loc().p] : v.rowOf(v.p); return L.find(m => ps.includes(m.p)); }
  const a = v.global(); let b = a + 900; if (v.mode !== 'scroll') b = v.page + 1 < v.pages ? gl({ ch: v.ch, off: v.startOfPage(v.page + 1) }) : gl({ ch: v.ch }) + B.doc.chapters[v.ch].len;
  return L.find(m => { const g = gl({ ch: m.ch, off: m.s }); return g >= a && g < Math.max(b, a + 1); });
}
async function toggleMark() {
  const m = markHere(); if (m) { await dropMark(m.id); toast('Bookmark removed.'); return; }
  const w = whereNow(); let text = ''; try { text = B.pdf ? (await B.pdf.paras(w.p)).map(x => x.t).join(' ').slice(0, 110) : B.doc.chapters[w.ch].text.slice(w.s, w.s + 110).replace(/\s+/g, ' ').trim(); } catch { /* picture page */ }
  await putMark({ id: newId(), b: B.book.id, k: 'bm', t: Date.now(), title: chapterNow().t?.title || '', text, ...w }); toast('Bookmark added.');
}

/* drawing */
async function addInk(i) { const m = { id: newId(), b: B.book.id, k: 'ink', t: Date.now(), ...i }; B.undo.push(m.id); await putMark(m); }
const undoInk = () => { const id = B.undo.pop(); if (id) dropMark(id); else toast('Nothing to undo.'); };
const PENS = [['#e0314b', 'Red'], ['#2563c9', 'Blue'], ['#1f8a4c', 'Green'], ['#f0a500', 'Orange'], ['#222222', 'Black'], ['#ffffff', 'White']];
function setTool(t) {
  if (B?.view) B.view.tool = t; if (t) stage.dataset.tool = t; else { delete stage.dataset.tool; hideDock('pen'); }
  $('#t-pen')?.setAttribute('aria-pressed', String(!!t)); if (!t || !B) return; hideSel(); const v = B.view; v.pen = { c: S.pen, w: S.penW };
  showDock('pen', ...PENS.map(([c, n]) => el('button', { type: 'button', class: 'ib dot', style: `--c:${c}`, 'aria-label': n + ' pen', title: n + ' pen', 'aria-pressed': String(t === 'pen' && S.pen === c), onclick: () => { S.pen = c; saveS(); setTool('pen'); } }, el('i'))),
    el('input', { type: 'range', id: 'pen-w', min: '1', max: '14', value: String(S.penW), 'aria-label': 'Pen width', oninput: e => { S.penW = v.pen.w = +e.target.value; saveS(); } }), ib('erase', 'Eraser', () => setTool(t === 'erase' ? 'pen' : 'erase'), { 'aria-pressed': String(t === 'erase') }), ib('undo', 'Undo last stroke', undoInk), ib('check', 'Finish drawing', () => setTool(null)));
}

/* toolbar over selected text */
let sel = null;
const hideSel = () => { selbar.hidden = true; sel = null; };
const endSel = () => { getSelection().removeAllRanges(); hideSel(); };
const hlOf = (d, c) => ({ id: newId(), b: B.book.id, k: 'hl', t: Date.now(), c, note: '', title: chapterNow().t?.title || '', ...d });
const onSel = debounce(() => {
  const s = getSelection(); if (!B?.view || B.view.tool) return;
  if (s.isCollapsed || !s.rangeCount || !stage.contains(s.anchorNode)) { if (sel && !sel.k) hideSel(); return; }
  const range = s.getRangeAt(0), d = B.view.fromSelection(range); if (!d?.text) return hideSel(); sel = d; showSel(lineRects(range).filter(r => r.bottom > 0 && r.top < innerHeight), null);
}, 180);
document.addEventListener('selectionchange', onSel);
function showSel(rs, mark) {
  const d = sel, T = (t, f) => el('button', { type: 'button', text: t, onclick: f }); if (!rs.length) rs = [{ left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 }];
  const color = k => { S.hl = k; saveS(); endSel(); putMark(mark ? { ...mark, c: k } : hlOf(d, k)); };
  selbar.textContent = '';
  selbar.append(...Object.entries(PEN_HL).map(([k, c]) => el('button', { type: 'button', class: 'dot', style: `--c:${c}`, 'aria-label': 'Highlight ' + { y: 'yellow', g: 'green', b: 'blue', p: 'pink' }[k], 'aria-pressed': String(mark?.c === k), onclick: () => color(k) }, el('i'))),
    T(mark?.note ? 'Edit note' : 'Note', () => noteDlg(mark || hlOf(d, S.hl))), T('Meaning', () => lookup('mean', d)), T('Translate', () => lookup('tran', d)), ...(WEB ? [] : [T('Explain', () => lookup('expl', d))]), T('Listen', () => { endSel(); say([{ text: d.text.slice(0, 1900) }], true); }), T('Copy', () => { copy(d.text); endSel(); }));
  if (mark) selbar.append(T('Delete', () => { dropMark(mark.id); endSel(); }));
  selbar.hidden = false; const w = selbar.offsetWidth, h = selbar.offsetHeight, t = Math.min(...rs.map(r => r.top)), b = Math.max(...rs.map(r => r.bottom));
  selbar.style.left = clamp((rs[0].left + rs[0].right) / 2 - w / 2, 8, Math.max(8, innerWidth - w - 8)) + 'px'; selbar.style.top = clamp(t - h - 10 > 60 ? t - h - 10 : b + 12, 8, innerHeight - h - 8) + 'px';
}
selbar.addEventListener('pointerdown', e => e.preventDefault());
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Copied.'); } catch { toast('Copying was blocked here. Select the text and press Ctrl C.'); } }
function noteDlg(m) {
  endSel(); const a = el('textarea', { class: 'fld', id: 'note', placeholder: 'Write your note' }); a.value = m.note || '';
  openDlg('Note', el('div', { class: 'form' }, el('p', { class: 'src', text: m.text }), a), { acts: [btn('Cancel', () => dlg.close()), btn('Save note', () => { putMark({ ...m, note: a.value.trim() }); dlg.close(); }, 'main')] }); a.focus();
}
let downAt = null; stage.addEventListener('pointerdown', e => { downAt = { x: e.clientX, y: e.clientY }; });
stage.addEventListener('click', e => {
  if (!B?.view || B.view.tool || !getSelection().isCollapsed || e.target.closest('a') || (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6)) return;
  const id = B.view.hitMark(e.clientX, e.clientY, e.target), m = id && B.marks.find(x => x.id === id);
  if (m) { const at = { left: e.clientX, right: e.clientX, top: e.clientY - 10, bottom: e.clientY + 10 }; setTimeout(() => { sel = m; showSel([at], m); }, 200); return; }
  if (!selbar.hidden) return hideSel(); const r = stage.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, sc = B.view.mode === 'scroll';
  if (reader.classList.contains('bare') && (sc || (x > .3 && x < .7))) return document.fullscreenElement ? document.exitFullscreen() : bare(false);
  if (matchMedia('(hover: none)').matches) { if (!sc && x < .25) go(-1); else if (!sc && x > .75) go(1); else bare(true); }
});

/* side panel */
let tab = null; const TABS = { toc: 'Contents', pages: 'Pages', bm: 'Bookmarks', notes: 'Notes', find: 'Search' };
function panel(t) {
  if (t === null || (tab === t && !side.hidden)) { side.hidden = true; tab = null; reader.classList.remove('side'); if (B?.view) B.view.setFind(null); return; }
  if (innerWidth <= 860) talk(false); if (tab === 'find' && t !== 'find') B.view.setFind(null); tab = t; side.hidden = false; reader.classList.add('side'); renderSide(); if (t === 'find') $('#find-q').focus();
}
function renderSide() {
  if (!B?.view || !tab) return; if (tab === 'find' && $('#find-q')) return; const old = $('.p-body', side), keep = old && side.dataset.tab === tab ? old.scrollTop : null, body = el('div', { class: 'p-body' }), hint = t => body.append(el('p', { class: 'hint', text: t })); side.dataset.tab = tab; side.textContent = '';
  side.append(el('div', { class: 'p-head' }, el('h2', { text: TABS[tab] }), ib('close', 'Close panel', () => panel(null))), el('div', { class: 'p-tabs' }, Object.entries(TABS).filter(([k]) => k !== 'pages' || B.pdf).map(([k, t]) => el('button', { type: 'button', text: t, 'aria-pressed': String(tab === k), onclick: () => { if (tab !== k) panel(k); } }))), body);
  if (tab === 'toc') {
    const T = flow() ? B.doc.toc : B.toc; if (!T.length) hint('This book has no table of contents. Use Pages or Search instead.');
    T.forEach((t, i) => body.append(el('button', { type: 'button', class: 'item', 'data-i': i, style: `padding-left:${10 + t.depth * 16}px`, text: t.title, onclick: () => jump(flow() ? { ch: t.ch, off: t.off } : { p: t.p }) })));
  }
  if (tab === 'pages') thumbs(body);
  if (tab === 'bm') {
    const L = B.marks.filter(m => m.k === 'bm').sort((a, b) => markPos(a) - markPos(b)); if (!L.length) hint('No bookmarks yet. Press B or the bookmark button to keep a page.');
    for (const m of L) body.append(el('div', { class: 'mk' }, el('button', { type: 'button', class: 'item', onclick: () => jump(markLoc(m)) }, el('b', { text: pageName(m) + (m.title ? ', ' + m.title : '') }), el('small', { text: m.text })), el('div', { class: 'row' }, el('span', { text: new Date(m.t).toLocaleDateString() }), ib('trash', 'Delete bookmark', () => dropMark(m.id)))));
  }
  if (tab === 'notes') {
    const L = B.marks.filter(m => m.k === 'hl').sort((a, b) => markPos(a) - markPos(b)); if (!L.length) hint('No highlights yet. Select words on the page to highlight them or add a note.'); else body.append(el('div', { class: 'quick', style: 'padding:0 0 8px' }, el('button', { type: 'button', class: 'chip', text: 'Export', onclick: exportNotes }), el('button', { type: 'button', class: 'chip', text: 'Copy all', onclick: () => copy(notesMd()) })));
    for (const m of L) body.append(el('div', { class: 'mk', style: `--c:${PEN_HL[m.c]}` }, el('button', { type: 'button', class: 'q', text: m.text, onclick: () => jump(markLoc(m)) }), m.note && el('p', { text: m.note }), el('div', { class: 'row' }, el('span', { text: pageName(m) }), el('span', { class: 'row' }, ib('edit', 'Edit note', () => noteDlg(m)), ib('trash', 'Delete highlight', () => dropMark(m.id))))));
  }
  if (tab === 'find') findPanel(body); if (keep != null) body.scrollTop = keep; else sideOn(true);
}
function sideOn(scroll) {
  const on = tab === 'toc' ? chapterNow().i : tab === 'pages' ? B.view.loc().p : null; if (on == null) return;
  for (const b of $$(tab === 'toc' ? '.item' : '.thumbs button', side)) { const y = +b.dataset.i === on; b.classList.toggle('on', y); if (y && scroll) b.scrollIntoView({ block: 'center' }); }
}
function thumbs(body) {
  const nb = B; let q = Promise.resolve();
  const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { const t = e.target; io.unobserve(t); q = q.then(async () => { if (B === nb && t.isConnected) t.append(await nb.pdf.thumb(+t.parentElement.dataset.i, 260)); }).catch(() => {}); } }, { root: body, rootMargin: '300px' });
  const g = el('div', { class: 'thumbs' }); body.append(g);
  for (let p = 1; p <= B.pdf.n; p++) { const s = B.pdf.sizes[p - 1], t = el('span', { class: 't', style: `aspect-ratio:${s.w}/${s.h}` }); g.append(el('button', { type: 'button', 'data-i': p, onclick: () => jump({ p }) }, t, 'Page ' + p)); io.observe(t); }
}

/* search in the book */
const snip = (t, i, n) => ({ a: (i > 40 ? '…' : '') + t.slice(Math.max(0, i - 40), i), m: t.slice(i, i + n), z: t.slice(i + n, i + n + 60) + '…' });
function findPanel(body) {
  const out = el('div'), st = el('p', { class: 'hint', role: 'status' }), MAX = 300; let job = 0;
  const run = debounce(async q => {
    const j = ++job, nb = B, hits = [], live = () => j === job && B === nb; q = q.trim(); out.textContent = ''; B.view.setFind(null); if (q.length < 2) { st.textContent = q ? 'Type at least two letters.' : ''; return; } st.textContent = 'Searching…'; const fl = flow();
    const add = h => {
      hits.push(h); const b = el('button', { type: 'button', class: 'item' }, el('small', { text: 'Page ' + (h.p || Math.floor(gl(h) / PG) + 1) }), h.a, el('b', { text: h.m }), h.z); out.append(b);
      b.onclick = async () => { $$('.item', out).forEach(x => x.classList.toggle('on', x === b)); b.scrollIntoView({ block: 'nearest' }); await B.view.goto(fl ? { ch: h.ch, off: h.off } : { p: h.p }); B.view.setFind(fl ? { hits, now: h } : { q, p: h.p, nth: h.nth }); if (phone()) side.hidden = true; };
    };
    if (fl) for (const [c, ch] of nb.doc.chapters.entries()) {
      const t = ch.text.toLowerCase(), low = q.toLowerCase(); let i = -1; while ((i = t.indexOf(low, i + 1)) >= 0 && hits.length < MAX) add({ ch: c, off: i, len: q.length, p: nb.doc.pageOf?.(c, i), ...snip(ch.text, i, q.length) });
      if (c % 10 === 9) await wait(0); if (!live()) return;
    } else { const sq = squashStr(q); for (let p = 1; p <= nb.pdf.n && hits.length < MAX && sq; p++) {
      const t = (await nb.pdf.lines(p)).map(l => l.t).join(' ').replace(/\s+/g, ' '); if (!live()) return; const map = []; let s = ''; for (let i = 0; i < t.length; i++) { const x = squash(t[i]); for (let k = 0; k < x.length; k++) map.push(i); s += x; }
      let i = -1, nth = 0; while ((i = s.indexOf(sq, i + 1)) >= 0 && hits.length < MAX) { const a = map[i], z = map[i + sq.length - 1] + 1; add({ p, nth: nth++, ...snip(t, a, z - a) }); }
      if (p % 25 === 0) { st.textContent = `Searching… page ${p} of ${nb.pdf.n}`; await wait(0); if (!live()) return; }
    } }
    st.textContent = hits.length ? `${hits.length}${hits.length >= MAX ? '+' : ''} result${hits.length === 1 ? '' : 's'}` : nb.pdf ? 'Nothing found. Scanned PDFs have no text to search.' : 'Nothing found.'; B.view.setFind(fl ? { hits } : { q });
  }, 260);
  const step = e => { if (e.key !== 'Enter') return; const L = $$('.item', out), i = L.findIndex(x => x.classList.contains('on')); L[(Math.max(i, e.shiftKey ? 0 : -1) + (e.shiftKey ? L.length - 1 : 1)) % L.length]?.click(); };
  body.append(el('input', { class: 'fld', type: 'search', id: 'find-q', placeholder: 'Find words in this book', 'aria-label': 'Find words in this book', oninput: e => run(e.target.value), onkeydown: step }), st, out);
}

/* export */
function notesMd() {
  let o = `# ${B.book.title}\n${B.book.author ? B.book.author + '\n' : ''}`, h = '';
  for (const m of B.marks.filter(m => m.k !== 'ink').sort((a, b) => markPos(a) - markPos(b))) { if ((m.title || '') !== h) { h = m.title || ''; if (h) o += `\n## ${h}\n`; } o += m.k === 'bm' ? `\n- Bookmark, ${pageName(m)}\n` : `\n> ${m.text}\n\n${m.note ? m.note + '\n\n' : ''}${pageName(m)}\n`; } return o;
}
async function exportNotes() {
  if (!B.marks.some(m => m.k !== 'ink')) return toast('There are no notes, highlights or bookmarks to export yet.');
  const md = notesMd(), name = B.book.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'Book', d = await Promise.race([cap('downloads'), wait(3000)]);
  if (d) try { await d.save({ filename: name + ' notes.md', data: md }); return; } catch (e) { console.warn(e); }
  if (WEB) { const u = URL.createObjectURL(new Blob([md], { type: 'text/markdown' })); el('a', { href: u, download: name + ' notes.md' }).click(); setTimeout(() => URL.revokeObjectURL(u), 10000); return toast('Your notes were saved as a file.'); }
  const a = el('textarea', { class: 'fld', readonly: true, style: 'min-height:300px' }); a.value = md; openDlg('Your notes', a, { acts: [btn('Copy all', () => copy(md), 'main')], wide: true });
}
