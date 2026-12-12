'use strict';
/* Two reading views with one interface: PageView (real PDF pages) and FlowView (reflowing text). */
const SVGN = 'http://www.w3.org/2000/svg';
const svg = (t, a) => { const n = document.createElementNS(SVGN, t); for (const k in a) n.setAttribute(k, a[k]); return n; };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pathD = pts => { let d = ''; for (let i = 0; i < pts.length; i += 2) d += (i ? 'L' : 'M') + pts[i] + ' ' + pts[i + 1]; return pts.length === 2 ? d + 'l.1 0' : d; };
const PEN_HL = { y: '#ffd84d', g: '#8fe08a', b: '#86c8ff', p: '#ff9ecb' };

function lineRects(range) {
  const out = [];
  for (const n of textNodesIn(range)) {
    const r = document.createRange(); r.setStart(n, n === range.startContainer ? range.startOffset : 0); r.setEnd(n, n === range.endContainer ? range.endOffset : n.length);
    for (const c of r.getClientRects()) {
      if (c.width < 1 || c.height < 2) continue; const l = out.at(-1);
      if (l && Math.abs(l.top - c.top) < c.height * .5 && c.left - l.right < c.height * 1.2 && c.left >= l.left - 2) { l.right = Math.max(l.right, c.right); l.top = Math.min(l.top, c.top); l.bottom = Math.max(l.bottom, c.bottom); }
      else out.push({ left: c.left, right: c.right, top: c.top, bottom: c.bottom });
    }
  }
  return out;
}

/* Turning a page: the old page swings over the spine to show the new one. */
async function turnPage(stage, box, dir, two, style, change) {
  if (style === 'none' || calm()) { await change(); return; }
  const snap = () => { const g = box.cloneNode(true), from = $$('canvas', box), to = $$('canvas', g); g.classList.add('turning'); $$('.textLayer', g).forEach(t => t.remove()); from.forEach((c, i) => { to[i].width = c.width; to[i].height = c.height; if (c.width) to[i].getContext('2d').drawImage(c, 0, 0); }); g.removeAttribute('id'); return g; };
  const old = snap(); old.scrollTop = 0; const top = box.scrollTop, left = box.scrollLeft; stage.append(old); old.scrollTop = top; old.scrollLeft = left;
  const ghosts = [old];
  try {
    await change();
    if (style === 'slide') {
      const o = { duration: 260, easing: 'cubic-bezier(.3,.7,.2,1)' };
      box.animate([{ transform: `translateX(${dir * 100}%)` }, { transform: 'none' }], o);
      await old.animate([{ transform: 'none' }, { transform: `translateX(${-dir * 100}%)` }], o).finished;
    } else if (two) {
      const a = dir > 0 ? 'inset(0 0 0 50%)' : 'inset(0 50% 0 0)', b = dir > 0 ? 'inset(0 50% 0 0)' : 'inset(0 0 0 50%)';
      const fold = old.cloneNode(true); $$('canvas', old).forEach((c, i) => { const t = $$('canvas', fold)[i]; t.width = c.width; t.height = c.height; if (c.width) t.getContext('2d').drawImage(c, 0, 0); });
      old.style.clipPath = b; fold.style.clipPath = a; const fresh = snap(); fresh.style.clipPath = b; fresh.style.visibility = 'hidden';
      stage.append(fold, fresh); ghosts.push(fold, fresh); fold.scrollTop = top; fresh.scrollTop = box.scrollTop;
      await fold.animate([{ transform: 'perspective(2200px) rotateY(0)' }, { transform: `perspective(2200px) rotateY(${-dir * 90}deg)`, filter: 'brightness(.8)' }], { duration: 210, easing: 'ease-in' }).finished;
      fold.remove(); fresh.style.visibility = '';
      await fresh.animate([{ transform: `perspective(2200px) rotateY(${dir * 90}deg)`, filter: 'brightness(.8)' }, { transform: 'perspective(2200px) rotateY(0)' }], { duration: 210, easing: 'ease-out' }).finished;
    } else {
      old.style.transformOrigin = dir > 0 ? 'left center' : 'right center';
      await old.animate([{ transform: 'perspective(2000px) rotateY(0)', opacity: 1 }, { transform: `perspective(2000px) rotateY(${-dir * 88}deg)`, opacity: .6 }], { duration: 340, easing: 'cubic-bezier(.5,0,.7,.6)' }).finished;
    }
  } finally { ghosts.forEach(g => g.remove()); }
}

/* Shared drawing input. `map(x,y)` gives an object with the target and its coordinates. */
function attachInk(view, host) {
  let cur = null;
  host.addEventListener('pointerdown', e => {
    if (!view.tool || e.button) return; e.preventDefault(); host.setPointerCapture(e.pointerId);
    if (view.tool === 'erase') { cur = { erase: true }; view.eraseAt(e.clientX, e.clientY); return; }
    const a = view.inkAnchor(e.clientX, e.clientY); if (!a) return;
    const path = svg('path', { class: 'stroke', stroke: view.pen.c, 'stroke-width': view.pen.w * a.unit }); a.svg.append(path);
    cur = { a, path, pts: [...a.pt(e.clientX, e.clientY)], x: e.clientX, y: e.clientY }; path.setAttribute('d', pathD(cur.pts));
  });
  host.addEventListener('pointermove', e => {
    if (!cur) return; if (cur.erase) return view.eraseAt(e.clientX, e.clientY);
    const fine = e.getCoalescedEvents?.() || []; for (const q of fine.length ? fine : [e]) { if (Math.hypot(q.clientX - cur.x, q.clientY - cur.y) < 2.2) continue; cur.x = q.clientX; cur.y = q.clientY; cur.pts.push(...cur.a.pt(q.clientX, q.clientY)); }
    cur.path.setAttribute('d', pathD(cur.pts));
  });
  const up = () => { if (cur && !cur.erase) view.hooks.ink({ ...cur.a.where, pts: cur.pts, c: view.pen.c, w: view.pen.w }); cur = null; };
  host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
}
function eraseNear(view, x, y) {
  for (const p of $$('.stroke[data-m]', view.root)) {
    const m = p.getScreenCTM(); if (!m) continue; const q = new DOMPoint(x, y).matrixTransform(m.inverse()), k = Math.hypot(m.a, m.b), pts = p.getAttribute('d').match(/-?[\d.]+/g).map(Number);
    for (let i = 0; i < pts.length - 1; i += 2) if (Math.hypot(pts[i] - q.x, pts[i + 1] - q.y) * k < 12) { const id = p.dataset.m; p.remove(); view.hooks.unink(id); break; }
  }
}

/* ======================= PDF pages ======================= */
class PageView {
  constructor(stage, pdf, o, hooks) {
    Object.assign(this, { stage, pdf, hooks, mode: o.mode, fit: o.fit, scale: o.scale || 1, crop: o.crop || null, p: 1, els: new Map(), marks: [], alive: true, tool: null, pen: { c: S.pen, w: S.penW }, find: null });
    this.inner = el('div', { class: 'pv-in' }); this.root = el('div', { class: 'pv view', tabindex: 0 }, this.inner); stage.append(this.root);
    this.root.addEventListener('scroll', () => this.onScroll(), { passive: true }); attachInk(this, this.root);
    this.layout(); this.measuring = pdf.measure(() => this.alive, () => { const a = this.loc(); this.layout(); this.goto(a); });
  }
  get n() { return this.pdf.n; }
  size(p) { const s = this.pdf.sizes[p - 1], c = this.crop || { w: 1, h: 1 }; return { w: s.w * c.w, h: s.h * c.h }; }
  rowOf(p) { if (this.mode !== 'spread') return [p]; if (p === 1) return [1]; const a = p - p % 2; return a + 1 <= this.n ? [a, a + 1] : [a]; }
  layout() {
    const W = this.root.clientWidth || this.stage.clientWidth, H = this.root.clientHeight || this.stage.clientHeight, pad = W < 600 ? 8 : 20, gap = 14;
    const rows = this.mode === 'scroll' ? Array.from({ length: this.n }, (_, i) => [i + 1]) : [this.rowOf(this.p)];
    const spread = this.mode === 'spread', ref = spread && this.rowOf(this.p).length === 1 ? 2 : 1;
    if (this.fit !== 'custom') {
      const list = this.mode === 'scroll' ? [this.size(this.p)] : rows[0].map(p => this.size(p)), w = list.reduce((a, s) => a + s.w, 0) * (spread && list.length === 1 ? ref : 1), h = Math.max(...list.map(s => s.h));
      const fw = (W - pad * 2) / w, fh = (H - pad * 2) / h; this.scale = clamp(this.fit === 'width' ? fw : Math.min(fw, fh), .1, 8);
    }
    const s = this.scale, R = this.rows = []; let y = pad, maxW = 0;
    for (const r of rows) { const d = r.map(p => this.size(p)), w = d.reduce((a, b) => a + b.w * s, 0), h = Math.max(...d.map(b => b.h * s)); R.push({ ps: r, y, w, h, d }); y += h + gap; maxW = Math.max(maxW, w); }
    const total = y - gap + pad, cw = Math.max(W, maxW + pad * 2); this.inner.style.width = cw + 'px'; this.inner.style.height = Math.max(this.mode === 'scroll' ? 0 : H, total) + 'px';
    const off = this.mode === 'scroll' ? 0 : Math.max(0, (H - total) / 2);
    this.box = new Map(); for (const r of R) { r.y += off; let x = (cw - r.w) / 2; r.ps.forEach((p, i) => { this.box.set(p, { x, y: r.y, w: r.d[i].w * s, h: r.d[i].h * s }); x += r.d[i].w * s; }); }
    for (const [p, e] of this.els) this.box.has(p) ? this.place(p, e) : this.drop(p);
    this.show();
  }
  place(p, e) {
    const b = this.box.get(p), c = this.crop || { x: 0, y: 0 }, z = this.pdf.sizes[p - 1], s = this.scale;
    e.box.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
    e.in.style.cssText = `left:${-c.x * z.w * s}px;top:${-c.y * z.h * s}px;width:${z.w * s}px;height:${z.h * s}px;--scale-factor:${s}`;
  }
  drop(p) { const e = this.els.get(p); e.task?.cancel(); e.box.remove(); this.els.delete(p); }
  visible() { const t = this.root.scrollTop, b = t + this.root.clientHeight; let lo = 0, hi = this.rows.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (this.rows[m].y + this.rows[m].h < t) lo = m + 1; else hi = m; } const out = []; for (let i = lo; i < this.rows.length && this.rows[i].y <= b; i++) out.push(i); return out.length ? out : [lo]; }
  show() {
    if (!this.alive) return;
    const v = this.visible(), a = Math.max(0, v[0] - 1), b = Math.min(this.rows.length - 1, v.at(-1) + 1), want = new Set(); for (let i = a; i <= b; i++) this.rows[i].ps.forEach(p => want.add(p));
    for (const p of [...this.els.keys()]) if (!want.has(p)) this.drop(p);
    const first = v.flatMap(i => this.rows[i].ps); for (const p of [...first, ...want]) this.draw(p);
  }
  draw(p) {
    let e = this.els.get(p);
    if (!e) { const inn = el('div', { class: 'pg-in' }), box = el('div', { class: 'pg', 'data-p': p }, inn); e = { box, in: inn, hl: el('div', { class: 'hls' }), ink: svg('svg', { class: 'ink', preserveAspectRatio: 'none' }), ready: null }; inn.append(e.hl, e.ink); this.els.set(p, e); this.inner.append(box); this.place(p, e); this.paintInk(p, e); }
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5), z = this.pdf.sizes[p - 1], k = Math.min(this.scale * dpr, Math.sqrt(16e6 / (z.w * z.h)));
    if (e.k === k) return e.ready; e.k = k; e.task?.cancel();
    return e.ready = (async () => {
      const pg = await this.pdf.page(p); if (this.els.get(p) !== e || e.k !== k) return;
      const v = pg.getViewport({ scale: k }), c = el('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
      try { e.task = pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: v }); await e.task.promise; } catch (x) { if (x.name !== 'RenderingCancelledException') console.warn(x); return; }
      if (this.els.get(p) !== e || e.k !== k) return; e.canvas?.remove(); e.canvas = c; e.in.prepend(c);
      if (!e.text) { e.text = el('div', { class: 'textLayer' }); const tv = pg.getViewport({ scale: this.scale }); e.in.append(e.text); try { await pdfjsLib.renderTextLayer({ textContentSource: await pg.getTextContent(), container: e.text, viewport: tv }).promise; } catch { /* page without text */ } e.textDone = true; this.paint(p); this.paintFind(); this.hooks.painted?.(p); }
    })();
  }
  drawn(p) { return Promise.race([this.draw(p) || Promise.resolve(), wait(2500)]); }
  onScroll() {
    if (this.mode !== 'scroll') return; this.raf ||= requestAnimationFrame(() => { this.raf = 0; if (!this.alive) return; this.show(); const y = this.root.scrollTop + this.root.clientHeight * .35; let p = this.p; for (const i of this.visible()) if (this.rows[i].y <= y) p = this.rows[i].ps[0]; if (this.root.scrollTop + this.root.clientHeight >= this.root.scrollHeight - 4) p = this.n; this.p = p; this.hooks.move(); });
  }
  loc() { const l = { p: this.p }; if (this.mode === 'scroll') { const b = this.box.get(this.p); if (b) l.y = +((this.root.scrollTop - b.y) / b.h).toFixed(4); } return l; }
  frac() { return (this.mode === 'spread' ? this.rowOf(this.p).at(-1) : this.p) / this.n; }
  async goto(l, anim) {
    const p = clamp(Math.round(l.p || 1), 1, this.n);
    if (this.mode === 'scroll') { this.p = p; const b = this.box.get(p), y = b.y + (l.y != null ? l.y * b.h : -8); this.root.scrollTop = Math.max(0, y); this.show(); this.hooks.move(); return; }
    const before = this.rowOf(this.p)[0], after = this.rowOf(p)[0];
    const change = async () => { this.p = p; this.layout(); this.root.scrollTop = 0; await Promise.all(this.rowOf(p).map(q => this.drawn(q))); };
    if (before !== after && anim) await turnPage(this.stage, this.root, after > before ? 1 : -1, this.mode === 'spread', S.turn, change); else await change();
    this.prefetch(); this.hooks.move();
  }
  prefetch() { const a = this.rowOf(this.p).at(-1) + 1; if (a <= this.n) this.pdf.page(a); }
  async turn(d) {
    if (this.mode === 'scroll') { this.root.scrollBy({ top: d * this.root.clientHeight * .88, behavior: calm() ? 'auto' : 'smooth' }); return true; }
    if (this.turning) return true; const r = this.rowOf(this.p), p = d > 0 ? r.at(-1) + 1 : r[0] - 1; if (p < 1 || p > this.n) return false;
    this.turning = true; try { await this.goto({ p: this.rowOf(p)[0] }, true); } finally { this.turning = false; } return true;
  }
  setMode(m) { const l = this.loc(); this.mode = m; this.layout(); this.goto({ p: l.p }); }
  setFit(f) { this.fit = f; const l = this.loc(); this.layout(); this.goto(l); }
  setCrop(c) { this.crop = c; const p = this.p; this.layout(); this.goto({ p }); }
  zoomTo(s, cx, cy) {
    s = clamp(s, .2, 8); const R = this.root.getBoundingClientRect(); cx ??= R.left + R.width / 2; cy ??= R.top + R.height / 2;
    const X = cx - R.left + this.root.scrollLeft, Y = cy - R.top + this.root.scrollTop; let near = this.p, best = 1e9;
    for (const p of this.els.keys()) { const b = this.box.get(p), d = Math.max(b.y - Y, Y - b.y - b.h, 0) + Math.max(b.x - X, X - b.x - b.w, 0); if (d < best) { best = d; near = p; } }
    const b = this.box.get(near), fx = (X - b.x) / b.w, fy = (Y - b.y) / b.h; this.fit = 'custom'; this.scale = s; this.layout(); const n = this.box.get(near);
    this.root.scrollLeft = n.x + fx * n.w - (cx - R.left); this.root.scrollTop = n.y + fy * n.h - (cy - R.top); this.show();
  }
  zoomLabel() { return Math.round(this.scale * 96 / 72 * 100) + '%'; }
  resize() { const l = this.loc(); this.layout(); this.goto(l); }
  setMarks(m) { this.marks = m; for (const [p, e] of this.els) { this.paint(p); this.paintInk(p, e); } }
  paint(p) {
    const e = this.els.get(p); if (!e) return; e.hl.textContent = ''; const z = this.pdf.sizes[p - 1];
    for (const m of this.marks) {
      if (m.k !== 'hl') continue; let rs = m.rects?.filter(r => r[0] === p).map(r => r.slice(1));
      if (!m.rects && m.p === p && e.textDone) { const r = locate(e.text, m.text); if (r) rs = this.toPage(lineRects(r), e); }
      for (const r of rs || []) e.hl.append(el('i', { class: 'hl ' + (m.note ? 'noted' : ''), 'data-m': m.id, style: `left:${r[0] * 100}%;top:${r[1] * 100}%;width:${r[2] * 100}%;height:${r[3] * 100}%;--c:${PEN_HL[m.c] || PEN_HL.y}` }));
    }
  }
  toPage(rects, e) { const b = e.in.getBoundingClientRect(); return rects.map(r => [(r.left - b.left) / b.width, (r.top - b.top) / b.height, (r.right - r.left) / b.width, (r.bottom - r.top) / b.height].map(v => +v.toFixed(5))); }
  paintInk(p, e) { const z = this.pdf.sizes[p - 1]; e.ink.setAttribute('viewBox', `0 0 ${z.w} ${z.h}`); e.ink.textContent = ''; for (const m of this.marks) if (m.k === 'ink' && m.p === p && m.pts) e.ink.append(svg('path', { class: 'stroke', d: pathD(m.pts), stroke: m.c, 'stroke-width': m.w * .75, 'data-m': m.id })); }
  inkAnchor(x, y) { const b = document.elementsFromPoint(x, y).find(n => n.classList?.contains('pg')); if (!b) return null; const p = +b.dataset.p, e = this.els.get(p), s = () => e.in.getBoundingClientRect(); return { svg: e.ink, unit: .75, where: { p }, pt: (X, Y) => { const r = s(); return [+((X - r.left) / this.scale).toFixed(1), +((Y - r.top) / this.scale).toFixed(1)]; } }; }
  eraseAt(x, y) { eraseNear(this, x, y); }
  hitMark(x, y) { for (const h of $$('.hl', this.root)) { const r = h.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return h.dataset.m; } return null; }
  fromSelection(range) {
    const rects = []; for (const [p, e] of this.els) if (e.text && range.intersectsNode(e.text)) { const b = e.in.getBoundingClientRect(); for (const r of this.toPage(lineRects(range).filter(r => r.top >= b.top - 2 && r.bottom <= b.bottom + 2 && r.left >= b.left - 2 && r.left <= b.right), e)) rects.push([p, ...r]); }
    const raw = textNodesIn(range).filter(n => n.parentElement?.closest('.textLayer')).map(n => n.data.slice(n === range.startContainer ? range.startOffset : 0, n === range.endContainer ? range.endOffset : undefined)).join(' ');
    return { p: rects.length ? Math.min(...rects.map(r => r[0])) : this.p, rects, text: raw.replace(/([a-z])- +([a-z])/g, '$1$2').replace(/\s+/g, ' ').trim() };
  }
  setFind(f) { this.find = f; this.paintFind(); }
  paintFind() {
    if (!window.Highlight) return; const all = new Highlight(), now = new Highlight(), say = new Highlight(), f = this.find;
    for (const [p, e] of this.els) { if (!e.textDone) continue; if (f?.q) for (let i = 0; i < 60; i++) { const r = locate(e.text, f.q, 0, i); if (!r) break; (f.p === p && f.nth === i ? now : all).add(r); } if (f?.say && f.p === p) { const r = locate(e.text, f.say); if (r) say.add(r); } }
    CSS.highlights.set('find', all); CSS.highlights.set('find-now', now); CSS.highlights.set('say', say);
  }
  async segments(from) { // text to read aloud, from a page on
    const out = []; for (let p = from; p <= this.n && out.length < 12; p++) for (const t of await this.pdf.paras(p)) for (const s of chunk(t.t)) out.push({ p, text: s.text }); return out;
  }
  destroy() { this.alive = false; for (const p of [...this.els.keys()]) this.drop(p); this.root.remove(); }
}

/* Long paragraphs are read in sentence groups. */
function chunk(text, max = 320) {
  const parts = window.Intl?.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)].map(s => s.segment) : text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  const out = []; let t = '', at = 0, s0 = 0;
  for (let p of parts) { while (p.length > 1800) { if (t) { out.push({ text: t, s: s0 }); t = ''; } out.push({ text: p.slice(0, 1800), s: at }); p = p.slice(1800); at += 1800; s0 = at; } if (t && t.length + p.length > max) { out.push({ text: t, s: s0 }); t = ''; s0 = at; } if (!t) s0 = at; t += p; at += p.length; }
  if (t.trim()) out.push({ text: t, s: s0 }); return out;
}

/* ======================= Flowing text ======================= */
class FlowView {
  constructor(stage, doc, o, hooks) {
    Object.assign(this, { stage, doc, hooks, mode: o.mode, ch: 0, page: 0, pages: 1, off: 0, secs: [], marks: [], alive: true, tool: null, pen: { c: S.pen, w: S.penW }, find: null, job: 0 });
    this.root = el('div', { class: 'fv view', tabindex: 0 }); stage.append(this.root); attachInk(this, this.root);
    this.root.addEventListener('scroll', () => this.onScroll(), { passive: true });
    this.root.addEventListener('click', e => { const a = e.target.closest?.('a[data-go]'); if (a) { e.preventDefault(); const l = this.doc.resolve?.(a.dataset.go); if (l) this.hooks.link(l); } else if (e.target.closest?.('a[href="#"]')) e.preventDefault(); });
    this.style(); this.build();
  }
  style() {
    const r = this.root.style, W = this.stage.clientWidth, H = this.stage.clientHeight, px = W < 600 ? 20 : 60, py = W < 600 ? 18 : 36, two = this.mode === 'spread' && W > 700, gap = two ? 72 : 40;
    const want = S.width * S.size, cw = Math.floor(Math.min(want, two ? (W - px * 2 - gap) / 2 : W - px * 2));
    this.cols = two ? 2 : 1; this.gap = gap; this.cw = cw; this.vw = cw * this.cols + gap * (this.cols - 1); this.vh = H - py * 2;
    for (const [k, v] of Object.entries({ '--fs': S.size + 'px', '--lh': S.lead, '--ff': FONTS[S.font] || FONTS.Literata, '--cw': cw + 'px', '--vw': this.vw + 'px', '--vh': this.vh + 'px', '--gap': gap + 'px', '--py': py + 'px', '--ta': S.justify ? 'justify' : 'start' })) r.setProperty(k, v);
    this.root.dataset.mode = this.mode === 'scroll' ? 'scroll' : 'paged';
  }
  build() {
    this.root.textContent = ''; this.secs = [];
    if (this.mode === 'scroll') { const per = this.cw / (S.size * .46); this.doc.chapters.forEach((c, i) => { const s = el('section', { class: 'doc', 'data-c': i, style: `min-height:${Math.max(120, c.len / per * S.size * S.lead * 1.12)}px` }); this.secs.push({ el: s, done: null }); this.root.append(s); }); }
    else { this.sec = el('section', { class: 'doc' }); this.root.append(el('div', { class: 'cols' }, this.sec)); this.shown = -1; }
  }
  async fill(sec, ch) {
    sec.textContent = ''; sec.append(this.doc.chapters[ch].frag.cloneNode(true)); this.decorate(sec, ch);
    const im = $$('img[data-src]', sec); await Promise.all(im.map(async i => { const u = await this.doc.img(i.dataset.src); if (!u) return i.remove(); i.src = u; i.alt ||= ''; await Promise.race([i.decode().catch(() => {}), wait(4000)]); }));
  }
  decorate(sec, ch) {
    for (const m of this.marks) {
      if (m.k === 'hl') {
        let r = null; if (m.ch === ch) r = rangeAt(sec, m.s, m.e);
        else if (m.ch == null && this.doc.pageAt) { const a = this.doc.pageAt[m.p]; if (a?.ch === ch) r = locate(sec, m.text, Math.max(0, a.off - 2)); }
        if (!r) continue; const a = r.startContainer, z = r.endContainer, so = r.startOffset, eo = r.endOffset;
        for (let n of textNodesIn(r)) { const s = n === a ? so : 0; let e = n === z ? eo : n.length; if (s >= e || (!n.data.slice(s, e).trim())) continue; if (e < n.length) n.splitText(e); if (s) n = n.splitText(s); const w = el('mark', { class: 'hl ' + (m.note ? 'noted' : ''), 'data-m': m.id, style: `--c:${PEN_HL[m.c] || PEN_HL.y}` }); n.replaceWith(w); w.append(n); }
      }
    }
    for (const m of this.marks) if (m.k === 'ink' && m.ch === ch && m.pts) { const s = this.inkSpan(sec, m.s); s.append(svg('path', { class: 'stroke', d: pathD(m.pts), stroke: m.c, 'stroke-width': m.w / 19, 'data-m': m.id })); }
  }
  inkSpan(sec, off) { const r = rangeAt(sec, off, off), g = svg('svg', { class: 'ink', viewBox: '0 0 1 1' }), a = el('span', { class: 'ink-a' }, g); r.collapse(true); r.insertNode(a); return g; }
  async paged(ch) { if (this.shown === ch) return; const j = ++this.job; this.shown = ch; await this.fill(this.sec, ch); if (j !== this.job) return; this.count(); this.paintFind(); }
  count() { const w = this.sec.scrollWidth; this.step = this.vw + this.gap; this.pages = Math.max(1, Math.ceil((w + this.gap - 4) / this.step)); }
  rectAt(sec, off) { for (const d of [0, 1, 4, 12, 40]) { const r = rangeAt(sec, off + d, off + d + 1), b = [...r.getClientRects()].find(x => x.height > 1); if (b) return b; } return null; }
  pageOfOff(off) { if (off <= 0) return 0; const b = this.rectAt(this.sec, off), o = this.sec.getBoundingClientRect(); return b ? clamp(Math.floor((b.left - o.left + 2) / this.step), 0, this.pages - 1) : off > this.doc.chapters[this.ch].len / 2 ? this.pages - 1 : 0; }
  startOfPage(p) { if (p <= 0) return 0; let lo = 0, hi = this.doc.chapters[this.ch].len - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (this.pageOfOff(m) >= p) hi = m; else lo = m + 1; } return lo; }
  setPage(p) { this.page = clamp(p, 0, this.pages - 1); this.sec.style.transform = `translateX(${-this.page * this.step}px)`; }
  async ensure(i) { const s = this.secs[i]; if (!s) return; return s.done ||= (async () => { const R = this.root, above = () => s.el.offsetTop + s.el.offsetHeight <= R.scrollTop + 1, up = above(), h = s.el.offsetHeight; await this.fill(s.el, i); s.el.style.minHeight = ''; if (up && this.alive) R.scrollTop += s.el.offsetHeight - h; this.paintFind(); })(); }
  near() { const t = this.root.scrollTop, H = this.root.clientHeight; return this.secs.map((s, i) => i).filter(i => { const e = this.secs[i].el; return e.offsetTop < t + H * 2.5 && e.offsetTop + e.offsetHeight > t - H * 1.5; }); }
  onScroll() {
    if (this.mode !== 'scroll') return; this.raf ||= requestAnimationFrame(() => { this.raf = 0; if (!this.alive || this.jumping) return; for (const i of this.near()) this.ensure(i); this.track(); });
  }
  track() {
    const t = this.root.scrollTop + 40; let i = 0; while (i < this.secs.length - 1 && this.secs[i + 1].el.offsetTop <= t) i++; this.ch = i; const s = this.secs[i].el, len = this.doc.chapters[i].len, y0 = this.root.getBoundingClientRect().top + 40;
    let lo = 0, hi = len - 1; if (this.secs[i].done) while (lo < hi) { const m = (lo + hi) >> 1, b = this.rectAt(s, m); if (b && b.bottom >= y0) hi = m; else lo = m + 1; } else lo = Math.floor(clamp((t - s.offsetTop) / s.offsetHeight, 0, 1) * len);
    this.off = lo; this.hooks.move();
  }
  loc() { const l = { ch: this.ch, off: this.off }; if (this.doc.pageOf) l.p = this.doc.pageOf(l.ch, l.off); return l; }
  global(l = this) { return this.doc.chapters[l.ch].start + l.off; }
  atEnd() { return this.mode === 'scroll' ? this.root.scrollTop + this.root.clientHeight >= this.root.scrollHeight - 8 : this.ch === this.doc.chapters.length - 1 && this.page >= this.pages - 1; }
  frac() { return this.atEnd() ? 1 : clamp(this.global() / this.doc.total, 0, .999); }
  at(g) { const c = this.doc.chapters; let i = 0; while (i < c.length - 1 && c[i + 1].start <= g) i++; return { ch: i, off: clamp(Math.floor(g - c[i].start), 0, c[i].len - 1) }; }
  norm(l) { if (l.ch != null && !(this.doc.pageAt && l.off == null)) return { ch: clamp(l.ch, 0, this.doc.chapters.length - 1), off: l.off || 0 }; return this.doc.pageAt?.[clamp(l.p || 1, 1, this.doc.pageAt.length - 1)] || { ch: 0, off: 0 }; }
  async goto(l, anim) {
    l = this.norm(l); const same = l.ch === this.ch, g0 = this.global(), g1 = this.global(l);
    if (this.mode === 'scroll') {
      this.jumping = true; try { await this.ensure(l.ch); const s = this.secs[l.ch].el; this.root.scrollTop = s.offsetTop; await Promise.all([l.ch - 1, l.ch + 1].map(i => this.ensure(i))); const b = l.off > 0 && this.rectAt(s, l.off); this.root.scrollTop = b ? this.root.scrollTop + b.top - this.root.getBoundingClientRect().top - 40 : s.offsetTop; } finally { this.jumping = false; }
      this.ch = l.ch; this.off = l.off; this.hooks.move(); return;
    }
    const change = async () => { this.ch = l.ch; await this.paged(l.ch); this.setPage(l.last ? this.pages - 1 : this.pageOfOff(l.off)); this.off = l.last ? this.startOfPage(this.page) : l.off; };
    if (anim && (!same || Math.abs(g1 - g0) > 0)) await turnPage(this.stage, this.root, g1 >= g0 ? 1 : -1, this.cols === 2, S.turn, change); else await change();
    this.hooks.move();
  }
  async turn(d) {
    if (this.mode === 'scroll') { this.root.scrollBy({ top: d * this.root.clientHeight * .88, behavior: calm() ? 'auto' : 'smooth' }); return true; }
    if (this.turning) return true; const p = this.page + d, C = this.doc.chapters.length; if ((p < 0 && this.ch === 0) || (p >= this.pages && this.ch === C - 1)) return false; this.turning = true;
    try {
      const flip = f => turnPage(this.stage, this.root, d, this.cols === 2, S.turn, f);
      if (p < 0) await flip(async () => { this.ch--; await this.paged(this.ch); this.setPage(this.pages - 1); this.off = this.startOfPage(this.page); });
      else if (p >= this.pages) await flip(async () => { this.ch++; await this.paged(this.ch); this.setPage(0); this.off = 0; });
      else await flip(async () => { this.setPage(p); this.off = this.startOfPage(p); });
    } finally { this.turning = false; } this.hooks.move(); return true;
  }
  async restyle() { const l = { ch: this.ch, off: this.off }; this.style(); if (this.mode === 'scroll') { this.build(); } else { this.count(); } await this.goto(l); }
  resize() { return this.restyle(); }
  async setMode(m) { const l = { ch: this.ch, off: this.off }; this.mode = m; this.style(); this.build(); await this.goto(l); }
  zoomLabel() { return Math.round(S.size / 19 * 100) + '%'; }
  async setMarks(m) {
    this.marks = m; const redo = async (s, i) => { const t = this.root.scrollTop; s.textContent = ''; const f = this.doc.chapters[i].frag.cloneNode(true), old = new Map(); for (const im of $$('img[data-src]', f)) old.set(im, await this.doc.img(im.dataset.src)); s.append(f); for (const [im, u] of old) if (u) im.src = u; this.decorate(s, i); if (this.mode === 'scroll') this.root.scrollTop = t; };
    if (this.mode === 'scroll') { for (const [i, s] of this.secs.entries()) if (s.done) { await s.done; await redo(s.el, i); } } else if (this.shown >= 0) await redo(this.sec, this.shown); this.paintFind();
  }
  secAt(node) { const s = (node.nodeType === 3 ? node.parentElement : node).closest('.doc'); return s && { el: s, ch: this.mode === 'scroll' ? +s.dataset.c : this.shown }; }
  inkAnchor(x, y) {
    const c = document.caretPositionFromPoint?.(x, y) || (r => r && { offsetNode: r.startContainer, offset: r.startOffset })(document.caretRangeFromPoint?.(x, y)), s = c && this.root.contains(c.offsetNode) && this.secAt(c.offsetNode); if (!s) return null;
    const off = offsetOf(s.el, c.offsetNode, c.offset), g = this.inkSpan(s.el, off), o = g.parentElement.getBoundingClientRect(), where = { ch: s.ch, s: off }; if (this.doc.pageOf) where.p = this.doc.pageOf(s.ch, off);
    return { svg: g, unit: 1 / 19, where, pt: (X, Y) => [+((X - o.left) / S.size).toFixed(2), +((Y - o.top) / S.size).toFixed(2)] };
  }
  eraseAt(x, y) { eraseNear(this, x, y); }
  hitMark(x, y, target) { return target?.closest?.('mark.hl')?.dataset.m || null; }
  fromSelection(range) {
    const a = this.secAt(range.startContainer), z = this.secAt(range.endContainer); if (!a) return null; const s = offsetOf(a.el, range.startContainer, range.startOffset), e = z && z.ch === a.ch ? offsetOf(a.el, range.endContainer, range.endOffset) : this.doc.chapters[a.ch].len;
    const r = rangeAt(a.el, s, e); let text = '', last = null; for (const n of textNodesIn(r)) { const b = n.parentElement.closest(BLOCKS); if (last && b !== last) text += ' '; last = b; text += n.data.slice(n === r.startContainer ? r.startOffset : 0, n === r.endContainer ? r.endOffset : undefined); }
    const o = { ch: a.ch, s, e, text: text.replace(/\s+/g, ' ').trim() }; if (this.doc.pageOf) o.p = this.doc.pageOf(a.ch, s); return o;
  }
  setFind(f) { this.find = f; this.paintFind(); }
  paintFind() {
    if (!window.Highlight) return; const all = new Highlight(), now = new Highlight(), say = new Highlight(), f = this.find;
    const list = this.mode === 'scroll' ? this.secs.map((s, i) => [s.el, i]).filter(([, i]) => this.secs[i].done) : this.shown >= 0 ? [[this.sec, this.shown]] : [];
    if (f) for (const [s, i] of list) { for (const h of f.hits || []) if (h.ch === i) (h === f.now ? now : all).add(rangeAt(s, h.off, h.off + h.len)); if (f.say && f.say.ch === i) say.add(rangeAt(s, f.say.s, f.say.e)); }
    CSS.highlights.set('find', all); CSS.highlights.set('find-now', now); CSS.highlights.set('say', say);
  }
  segments(ch, off) {
    const out = []; for (let i = ch; i < this.doc.chapters.length && out.length < 12; i++) { const f = this.doc.chapters[i].frag; for (const b of leafBlocks(f)) { const s = offsetOf(f, b), t = b.textContent; if (i === ch && s + t.length <= off) continue; for (const c of chunk(t)) { const a = s + c.s; if (i === ch && a + c.text.length <= off) continue; if (c.text.trim()) out.push({ ch: i, s: a, e: a + c.text.length, text: c.text.replace(/\s+/g, ' ').trim() }); if (out.length > 40) return out; } } } return out;
  }
  destroy() { this.alive = false; this.root.remove(); }
}
const FONTS = {
  Literata: "'Literata',Georgia,serif", Lora: "'Lora',Georgia,serif", Georgia: 'Georgia,"Times New Roman",serif', 'Atkinson Hyperlegible': "'Atkinson Hyperlegible',Verdana,sans-serif",
  Figtree: "'Figtree',system-ui,sans-serif", OpenDyslexic: "'OpenDyslexic',Verdana,sans-serif"
};
