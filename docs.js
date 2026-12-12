'use strict';
/* Opening books: EPUB and TXT become a flow document; PDF keeps its pages and can also be turned into one. */
const LIBS = {
  pdf: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  zip: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  pure: 'https://cdn.jsdelivr.net/npm/dompurify@3.5.0/dist/purify.min.js'
};
const libMemo = {};
function lib(name) {
  return libMemo[name] ||= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = LIBS[name];
    s.onload = () => { if (name === 'pdf') pdfjsLib.GlobalWorkerOptions.workerSrc = LIBS.pdf.replace('pdf.min', 'pdf.worker.min'); ok(); };
    s.onerror = () => { delete libMemo[name]; s.remove(); no(new Error('Could not load the book engine. Check your internet connection and try again.')); };
    document.head.append(s);
  });
}

async function fileId(blob) {
  const buf = await blob.arrayBuffer();
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return 'b' + [...h.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function sniff(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer()), s = String.fromCharCode(...head);
  if (s.includes('%PDF-')) return 'pdf';
  if (s.startsWith('PK')) return 'epub';
  if (/\.(txt|md|text)$/i.test(file.name) || file.type.startsWith('text/plain')) return 'txt';
  return null;
}
const titleFromName = n => n.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled';

/* ---------- text positions ---------- */
const walker = root => document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
function offsetOf(root, node, inner = 0) {
  const w = walker(root); let n, t = 0;
  if (node.nodeType === 3) { while ((n = w.nextNode())) { if (n === node) return t + inner; t += n.length; } return t; }
  const target = node.childNodes[inner] || null;
  while ((n = w.nextNode())) {
    if (target ? (target === n || target.contains(n) || (target.compareDocumentPosition(n) & 4)) : (!node.contains(n) && (node.compareDocumentPosition(n) & 4))) return t;
    t += n.length;
  }
  return t;
}
function rangeAt(root, s, e) {
  const w = walker(root), r = document.createRange(); let n, t = 0, set = false, last = null;
  while ((n = w.nextNode())) {
    last = n;
    if (!set && s < t + n.length) { r.setStart(n, Math.max(0, s - t)); set = true; }
    if (set && e <= t + n.length) { r.setEnd(n, Math.max(0, e - t)); return r; }
    t += n.length;
  }
  if (!last) { r.selectNodeContents(root); return r; }
  if (!set) r.setStart(last, last.length);
  r.setEnd(last, last.length); return r;
}
const squash = c => { const x = c.normalize('NFKC').toLowerCase(); return /^[\s­​\-‐‑]*$/.test(x) ? '' : x; };
const squashStr = s => [...s].map(squash).join('');
/* Finds text in rendered content, ignoring line breaks, spaces and hyphens. */
function locate(root, needle, from = 0, nth = 0) {
  const q = squashStr(needle); if (!q) return null;
  const w = walker(root), map = []; let hay = '', n, t = 0;
  while ((n = w.nextNode())) {
    if (t + n.length > from) for (let i = Math.max(0, from - t); i < n.data.length; i++) { const x = squash(n.data[i]); for (let k = 0; k < x.length; k++) map.push(n, i); hay += x; }
    t += n.length;
  }
  let at = -1; do { at = hay.indexOf(q, at + 1); } while (at >= 0 && nth-- > 0);
  if (at < 0) return null;
  const r = document.createRange(), z = at + q.length - 1;
  r.setStart(map[at * 2], map[at * 2 + 1]); r.setEnd(map[z * 2], map[z * 2 + 1] + 1); return r;
}
function textNodesIn(range) {
  const root = range.commonAncestorContainer; if (root.nodeType === 3) return [root];
  const w = walker(root), out = []; let n;
  while ((n = w.nextNode())) if (range.intersectsNode(n)) out.push(n);
  return out;
}

/* ---------- flow documents ---------- */
function finishFlow(chapters, toc, extra) {
  chapters = chapters.filter(Boolean); let t = 0;
  for (const c of chapters) { c.text = c.frag.textContent; c.len = Math.max(1, c.text.length); c.start = t; t += c.len; }
  return { chapters, total: t, toc: toc.length ? toc : chapters.map((c, i) => ({ title: c.title, depth: 0, ch: i, off: 0 })), img: async () => null, ...extra };
}
const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,th,dt,dd,figcaption,div,section,article,aside';
function leafBlocks(root) { return $$(BLOCKS, root).filter(b => !b.querySelector(BLOCKS) && b.textContent.trim()); }

async function openTxt(blob, name) {
  const buf = new Uint8Array(await blob.arrayBuffer()); let s;
  if (buf[0] === 0xff && buf[1] === 0xfe) s = new TextDecoder('utf-16le').decode(buf);
  else if (buf[0] === 0xfe && buf[1] === 0xff) s = new TextDecoder('utf-16be').decode(buf);
  else try { s = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { s = new TextDecoder('windows-1252').decode(buf); }
  const lines = s.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const blanks = lines.filter(l => !l.trim()).length, wrapped = blanks > lines.length * .04;
  const paras = []; let cur = [];
  const flush = () => { if (cur.length) paras.push(cur.join(' ').replace(/\s+/g, ' ').trim()); cur = []; };
  for (const l of lines) { if (!l.trim()) flush(); else { cur.push(l.trim()); if (!wrapped) flush(); } }
  flush();
  const isHead = p => p.length < 80 && /^(#{1,3}\s+\S|(chapter|part|book|section|act|scene|canto|letter)\s+([ivxlcdm]+|\d+|[a-z]+)\b|prologue\b|epilogue\b|preface\b|introduction\b|foreword\b|appendix\b)/i.test(p) && !/[,;]$/.test(p);
  const chapters = []; let c = null, size = 0;
  const start = t => { c = { title: t, frag: document.createDocumentFragment() }; size = 0; chapters.push(c); };
  for (const p of paras) {
    if (isHead(p)) { const t = p.replace(/^#+\s*/, ''); start(t); c.frag.append(el('h2', { text: t })); continue; }
    if (!c || size > 24000) start(c ? 'Part ' + (chapters.length + 1) : 'Beginning');
    c.frag.append(el('p', { text: p })); size += p.length;
  }
  if (!chapters.length) throw new Error('This text file is empty.');
  return finishFlow(chapters, [], { meta: { title: titleFromName(name), author: '' } });
}

const nsAll = (n, t) => [...n.getElementsByTagNameNS('*', t)];
function resolvePath(base, rel) {
  try { const u = new URL(rel, 'http://x/' + base.split('/').map(encodeURIComponent).join('/')); return u.host === 'x' ? { path: decodeURIComponent(u.pathname.slice(1)), id: decodeURIComponent(u.hash.slice(1)) } : null; } catch { return null; }
}
async function openEpub(blob, name, prog = () => {}) {
  await Promise.all([lib('zip'), lib('pure')]);
  let zip; try { zip = await JSZip.loadAsync(blob); } catch { throw new Error('This EPUB file is damaged and can’t be opened.'); }
  const lower = new Map(Object.keys(zip.files).map(k => [k.toLowerCase(), k]));
  const entry = p => zip.file(p) || zip.file(lower.get(p.toLowerCase()) || '\u0000');
  const text = async p => { const f = entry(p); return f ? f.async('string') : null; };
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const enc = await text('META-INF/encryption.xml');
  if (enc) { const bad = nsAll(xml(enc), 'CipherReference').some(r => /\.(x?html?|xml|css|ncx)$/i.test(r.getAttribute('URI') || '')); if (bad) throw new Error('This book is copy-protected (DRM), so it can only be opened in the store’s own app.'); }
  const cont = await text('META-INF/container.xml'); if (!cont) throw new Error('This file is not a readable EPUB book.');
  const opfPath = nsAll(xml(cont), 'rootfile')[0]?.getAttribute('full-path'), opfS = opfPath && await text(opfPath);
  if (!opfS) throw new Error('This EPUB is missing its contents file.');
  const opf = xml(opfS), man = new Map();
  for (const i of nsAll(opf, 'item')) { const r = resolvePath(opfPath, i.getAttribute('href') || ''); if (r) man.set(i.getAttribute('id'), { path: r.path, type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' }); }
  const meta = { title: nsAll(opf, 'title')[0]?.textContent.trim() || titleFromName(name), author: nsAll(opf, 'creator').map(x => x.textContent.trim()).filter(Boolean).join(', ') };
  const coverId = nsAll(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const coverItem = [...man.values()].find(i => /cover-image/.test(i.props)) || man.get(coverId) || [...man.entries()].find(([k, i]) => /cover/i.test(k) && i.type.startsWith('image/'))?.[1];
  const urls = new Map(), types = new Map([...man.values()].map(i => [i.path, i.type]));
  const img = p => { if (!urls.has(p)) urls.set(p, (async () => { const f = entry(p); if (!f) return null; const b = await f.async('arraybuffer'); const ext = p.split('.').pop().toLowerCase(); return URL.createObjectURL(new Blob([b], { type: types.get(p) || ({ jpg: 'image/jpeg', svg: 'image/svg+xml' })[ext] || 'image/' + ext })); })()); return urls.get(p); };

  /* Keep only the meaning of the book's own styles: italic, bold, centred, right, small caps. */
  const flags = new Map();
  for (const i of man.values()) if (i.type === 'text/css') {
    const css = ((await text(i.path)) || '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      let f = ''; const d = m[2];
      if (/font-style\s*:\s*(italic|oblique)/i.test(d)) f += 'i'; if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(d)) f += 'b';
      if (/text-align\s*:\s*center/i.test(d)) f += 'c'; if (/text-align\s*:\s*right/i.test(d)) f += 'r'; if (/font-variant[^:]*:\s*small-caps/i.test(d)) f += 's';
      if (f) for (const s of m[1].split(',')) { const k = s.trim().match(/^(?:[a-z0-9]+)?\.([\w-]+)$/i); if (k) flags.set(k[1], (flags.get(k[1]) || '') + f); }
    }
  }
  const spine = nsAll(opf, 'itemref').map(r => man.get(r.getAttribute('idref'))).filter(i => i && /html|xml/.test(i.type));
  const chapters = [], byPath = new Map(); let n = 0;
  for (const it of spine) {
    prog(n++ / spine.length); if (n % 8 === 0) await wait(0);
    const src = await text(it.path); if (src == null) continue;
    let d = new DOMParser().parseFromString(src, 'application/xhtml+xml'); if (d.querySelector('parsererror')) d = new DOMParser().parseFromString(src, 'text/html');
    const body = d.body || nsAll(d, 'body')[0]; if (!body) continue;
    const box = document.implementation.createHTMLDocument('').createElement('div'); box.append(...[...body.childNodes].map(x => box.ownerDocument.importNode(x, true)));
    for (const s of $$('svg', box)) { const im = nsAll(s, 'image')[0]; const h = im && (im.getAttribute('href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || im.getAttribute('xlink:href')); if (h) { const i = box.ownerDocument.createElement('img'); i.setAttribute('src', h); s.replaceWith(i); } }
    for (const e of $$('*', box)) {
      const id = e.getAttribute('id') || (e.localName === 'a' && e.getAttribute('name')); if (id) e.setAttribute('data-id', id);
      let f = ''; for (const c of e.classList) f += flags.get(c) || ''; const st = e.getAttribute('style') || '';
      if (/italic/.test(st)) f += 'i'; if (/font-weight:\s*(bold|[6-9]00)/.test(st)) f += 'b'; if (/text-align:\s*center/.test(st)) f += 'c';
      if (f) e.setAttribute('data-e', [...new Set(f)].join(' '));
      if (e.localName === 'img') { const r = resolvePath(it.path, e.getAttribute('src') || ''); e.removeAttribute('src'); e.removeAttribute('srcset'); if (r) e.setAttribute('data-src', r.path); }
      if (e.localName === 'a' && e.hasAttribute('href')) { const r = resolvePath(it.path, e.getAttribute('href')); if (r) { e.setAttribute('data-go', r.path + '#' + r.id); e.setAttribute('href', '#'); } }
    }
    const frag = document.importNode(DOMPurify.sanitize(box.innerHTML, { RETURN_DOM_FRAGMENT: true, FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea', 'audio', 'video', 'link', 'meta'], FORBID_ATTR: ['style', 'class', 'id', 'name', 'width', 'height', 'align', 'bgcolor', 'color'] }), true);
    for (const a of $$('a[href]', frag)) if (!a.dataset.go) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    if (!frag.textContent.trim() && !frag.querySelector('img,svg')) { byPath.set(it.path, Math.max(0, chapters.length)); continue; }
    byPath.set(it.path, chapters.length);
    chapters.push({ title: (frag.querySelector('h1,h2,h3')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90), frag });
  }
  if (!chapters.length) throw new Error('No readable pages were found in this EPUB.');
  const toc = [], add = (title, depth, base, href) => { const r = resolvePath(base, href || ''); if (title && r && byPath.has(r.path)) toc.push({ title: title.replace(/\s+/g, ' ').trim(), depth, ch: Math.min(byPath.get(r.path), chapters.length - 1), id: r.id }); };
  const nav = [...man.values()].find(i => /\bnav\b/.test(i.props)), ncx = [...man.values()].find(i => /ncx/.test(i.type));
  if (nav) {
    const d = new DOMParser().parseFromString((await text(nav.path)) || '', 'text/html'), root = $$('nav', d).find(x => /toc/.test(x.getAttribute('epub:type') || x.getAttribute('role') || '')) || $('nav', d);
    const go = (ol, k) => { for (const li of ol ? [...ol.children] : []) { const a = [...li.children].find(x => x.matches('a,span')); if (a) add(a.textContent, k, nav.path, a.getAttribute('href')); go([...li.children].find(x => x.localName === 'ol'), k + 1); } };
    if (root) go($('ol', root), 0);
  }
  if (!toc.length && ncx) {
    const go = (p, k) => { for (const x of [...p.children].filter(y => y.localName === 'navPoint')) { const kid = t => [...x.children].find(y => y.localName === t); add(kid('navLabel')?.textContent || '', k, ncx.path, kid('content')?.getAttribute('src')); go(x, k + 1); } };
    const m = nsAll(xml((await text(ncx.path)) || '<a/>'), 'navMap')[0]; if (m) go(m, 0);
  }
  for (const t of toc) { const a = t.id && $(`[data-id="${CSS.escape(t.id)}"]`, chapters[t.ch].frag); t.off = a ? offsetOf(chapters[t.ch].frag, a) : 0; if (!t.off && !chapters[t.ch].named) { chapters[t.ch].title = t.title; chapters[t.ch].named = 1; } }
  chapters.forEach((c, i) => { c.title ||= 'Section ' + (i + 1); });
  const doc = finishFlow(chapters, toc, { meta, img });
  doc.cover = async () => { const p = coverItem?.path || chapters[0].frag.querySelector('img')?.dataset.src; return p ? img(p) : null; };
  doc.resolve = go => { const [p, id] = go.split('#'); if (!byPath.has(p)) return null; const ch = Math.min(byPath.get(p), chapters.length - 1), a = id && $(`[data-id="${CSS.escape(id)}"]`, chapters[ch].frag); return { ch, off: a ? offsetOf(chapters[ch].frag, a) : 0 }; };
  doc.close = async () => { for (const u of urls.values()) { const x = await u; if (x) URL.revokeObjectURL(x); } };
  return doc;
}

/* ---------- PDF ---------- */
class PdfBook {
  static async open(blob, askPassword) {
    await lib('pdf');
    const task = pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false });
    if (askPassword) task.onPassword = async (set, why) => { const p = await askPassword(why === 2); if (p == null) task.destroy(); else set(p); };
    let pdf; try { pdf = await task.promise; } catch (e) {
      if (e.name === 'PasswordException' || /destroyed/i.test(e.message)) throw new Error('This PDF needs its password to open.');
      throw new Error('This PDF is damaged or not a real PDF, so it can’t be opened.');
    }
    const b = new PdfBook(); b.pdf = pdf; b.n = pdf.numPages; b.pages = new Map(); b.lines_ = new Map(); b.sizes = [];
    const v = (await b.page(1)).getViewport({ scale: 1 }); b.sizes = Array.from({ length: b.n }, () => ({ w: v.width, h: v.height }));
    return b;
  }
  page(p) { if (!this.pages.has(p)) this.pages.set(p, this.pdf.getPage(p)); return this.pages.get(p); }
  async meta(name) { let t = '', a = ''; try { const m = (await this.pdf.getMetadata()).info; t = (m.Title || '').trim(); a = (m.Author || '').trim(); } catch { /* none */ } if (!t || /^(untitled|microsoft word)|\.(docx?|indd|pdf|tex|dvi)$/i.test(t)) t = titleFromName(name); return { title: t, author: a }; }
  async measure(alive, changed) { // true page sizes, in the background
    let diff = false;
    for (let p = 2; p <= this.n && alive(); p++) { const v = (await this.page(p)).getViewport({ scale: 1 }), s = this.sizes[p - 1]; if (Math.abs(v.width - s.w) > .5 || Math.abs(v.height - s.h) > .5) { this.sizes[p - 1] = { w: v.width, h: v.height }; diff = true; } if (p % 60 === 0) { if (diff) changed(); diff = false; await wait(0); } }
    if (diff && alive()) changed();
  }
  async toc() {
    if (this.toc_) return this.toc_; const out = [];
    const go = async (items, k) => { for (const i of items || []) { try { let d = i.dest; if (typeof d === 'string') d = await this.pdf.getDestination(d); if (d) out.push({ title: (i.title || '').trim() || 'Untitled', depth: k, p: (typeof d[0] === 'number' ? d[0] : await this.pdf.getPageIndex(d[0])) + 1 }); } catch { /* broken entry */ } if (k < 4) await go(i.items, k + 1); } };
    try { await go(await this.pdf.getOutline(), 0); } catch { /* no outline */ }
    return this.toc_ = out;
  }
  async lines(p) {
    if (this.lines_.has(p)) return this.lines_.get(p);
    const tc = await (await this.page(p)).getTextContent(), out = []; let c = null;
    const push = () => { if (c && c.t.trim()) { const l = out.at(-1); if (l && Math.abs(l.y - c.y) < l.h * .3 && c.x >= l.x1 - 1) { l.t += (/\s$/.test(l.t) ? '' : ' ') + c.t; l.x1 = c.x1; } else out.push(c); } c = null; };
    for (const i of tc.items) {
      if (i.str == null) continue; const h = Math.hypot(i.transform[2], i.transform[3]) || i.height || 10, x = i.transform[4], y = i.transform[5];
      if (i.str) {
        if (c && Math.abs(y - c.y) > Math.max(c.h, h) * .6) push();
        if (!c) c = { x, y, h, x1: x, t: '' };
        if (c.t && x - c.x1 > h * .18 && !/\s$/.test(c.t) && !/^\s/.test(i.str)) c.t += ' ';
        c.t += i.str; c.x1 = Math.max(c.x1, x + i.width); if (i.str.trim().length > 2) c.h = Math.max(c.h, h);
      }
      if (i.hasEOL) push();
    }
    push(); this.lines_.set(p, out); return out;
  }
  ends(L) { if (!L.length) return []; let t = L[0], b = L[0]; for (const l of L) { if (l.y > t.y) t = l; if (l.y < b.y) b = l; } return t === b ? [t] : [t, b]; } // top and bottom line on the page
  heads() { return this.heads_ ||= this.repeated(2, Math.min(this.n, 25)); }
  async repeated(a, b, each) { // running headers and footers
    const seen = new Map(); for (let p = a; p <= b; p++) { for (const l of this.ends(await this.lines(p))) { const k = l.t.trim().replace(/\d+/g, '#'); seen.set(k, (seen.get(k) || 0) + 1); } if (each && await each(p) === false) return null; }
    return new Set([...seen].filter(([k, c]) => c >= 3 && k.length < 90).map(([k]) => k));
  }
  async paras(p, drop) {
    drop ||= await this.heads(); const all = await this.lines(p), ends = this.ends(all), L = all.filter(l => { const edge = ends.includes(l), t = l.t.trim(); return !(edge && (/^[\divxlc\s\-–—|.]{1,9}$/i.test(t) && /\d|^[ivxlc]+$/i.test(t) || drop?.has(t.replace(/\d+/g, '#')))); });
    if (!L.length) return [];
    const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1], H = med(L.map(l => l.h)), gaps = L.slice(1).map((l, i) => L[i].y - l.y).filter(g => g > 0), G = gaps.length ? med(gaps) : H * 1.3, right = Math.max(...L.map(l => l.x1)), left = med(L.map(l => l.x));
    const out = []; let c = null;
    for (let i = 0; i < L.length; i++) {
      const l = L[i], v = L[i - 1], t = l.t.replace(/\s+/g, ' ').trim(), gap = v ? v.y - l.y : 0;
      const brk = !v || gap > G * 1.45 || gap < -H || Math.abs(l.h - v.h) > H * .18 || (l.x - left > H * .8 && v.x - left < H * .5 && l.x - left < H * 5) || (v.x1 < right - (right - left) * .18 && /[.!?:”"’)]\s*$/.test(v.t));
      if (brk) { c = { t, h: l.h, big: l.h > H * 1.22 && t.length < 120 }; out.push(c); }
      else if (/[a-zà-ÿ]-$/.test(c.t) && /^[a-zà-ÿ]/.test(t)) c.t = c.t.slice(0, -1) + t; else c.t += ' ' + t;
    }
    return out;
  }
  async pageText(p) { return (await this.paras(p)).map(x => x.t).join('\n'); }
  async toFlow(prog, alive) {
    if (this.flow) return this.flow;
    const drop = await this.repeated(1, this.n, async p => { if (p % 10 === 0) { prog(p / this.n); await wait(0); } return alive(); }); if (!drop) return null;
    const toc = await this.toc();
    let cuts = [...new Map(toc.filter(t => t.depth === 0).map(t => [t.p, t.title]))].sort((a, b) => a[0] - b[0]);
    if (cuts.length < 2) cuts = Array.from({ length: Math.ceil(this.n / 10) }, (_, i) => [i * 10 + 1, `Pages ${i * 10 + 1}–${Math.min(this.n, i * 10 + 10)}`]);
    else if (cuts[0][0] > 1) cuts.unshift([1, 'Opening pages']);
    const chapters = [], at = [];
    for (let c = 0; c < cuts.length; c++) {
      const frag = document.createDocumentFragment(); let last = null, len = 0; const end = cuts[c + 1]?.[0] || this.n + 1;
      for (let p = cuts[c][0]; p < end; p++) {
        at[p] = { ch: c, off: len };
        (await this.paras(p, drop)).forEach((x, i) => {
          if (!i && last && !x.big && !/[.!?:”"’)]\s*$/.test(last.textContent) && /^[a-zà-ÿ]/.test(x.t) && last.localName === 'p') { const hy = /[a-zà-ÿ]-$/.test(last.textContent); if (hy) { last.lastChild.data = last.lastChild.data.slice(0, -1); len--; at[p].off--; } last.append((hy ? '' : ' ') + x.t); len += x.t.length + (hy ? 0 : 1); return; }
          last = el(x.big ? 'h3' : 'p', { text: x.t }); len += x.t.length; frag.append(last);
        });
      }
      chapters.push({ title: cuts[c][1], frag, pages: [cuts[c][0], end - 1] });
    }
    const f = finishFlow(chapters, toc.map(t => ({ ...t, ...at[t.p] })), { pageAt: at });
    if (f.total < this.n * 25) throw new Error('This PDF is made of scanned pictures, so there is no text to reflow. Page view still works.');
    f.pageOf = (ch, off) => { const [a, b] = chapters[ch].pages; let p = a; for (let i = a; i <= b; i++) if (at[i].off <= off) p = i; return p; };
    return this.flow = f;
  }
  async crop() { // content box shared by all pages, from a sample
    const pick = new Set(); for (let i = 0; i < 9; i++) pick.add(clamp(Math.round(1 + (this.n - 1) * (i + .5) / 9), 1, this.n));
    const B = []; for (const p of pick) {
      const pg = await this.page(p), v1 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: 220 / v1.width }), c = el('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
      const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: x, viewport: v }).promise;
      const d = x.getImageData(0, 0, c.width, c.height).data; let l = c.width, t = c.height, r = 0, b = 0;
      for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) { const k = (j * c.width + i) * 4; if (d[k] + d[k + 1] + d[k + 2] < 660) { if (i < l) l = i; if (i > r) r = i; if (j < t) t = j; if (j > b) b = j; } }
      if (r > l && b > t) B.push([l / c.width, t / c.height, (r + 1) / c.width, (b + 1) / c.height]);
    }
    if (!B.length) return null;
    const pad = .015, x = Math.max(0, Math.min(...B.map(b => b[0])) - pad), y = Math.max(0, Math.min(...B.map(b => b[1])) - pad);
    return { x, y, w: Math.min(1, Math.max(...B.map(b => b[2])) + pad) - x, h: Math.min(1, Math.max(...B.map(b => b[3])) + pad) - y };
  }
  async thumb(p, width) {
    const pg = await this.page(p), v = pg.getViewport({ scale: width / pg.getViewport({ scale: 1 }).width }), c = el('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
    await pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; return c;
  }
  close() { this.pdf.destroy(); }
}

async function shrinkCover(url) {
  try { const i = new Image(); i.src = url; await i.decode(); const k = Math.min(1, 360 / i.naturalWidth), c = el('canvas'); c.width = i.naturalWidth * k; c.height = i.naturalHeight * k; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .82); } catch { return null; }
}
