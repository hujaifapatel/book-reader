'use strict';
/* Helpers, on-device storage and private sync. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = ms => new Promise(r => setTimeout(r, ms));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const debounce = (f, ms) => { let t; const g = (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; g.cancel = () => clearTimeout(t); return g; };
const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'text') n.textContent = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
}

const ICONS = {
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', list: 'M4 6h16M4 12h11M4 18h16', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  mark: 'M7 4h10v16l-5-4-5 4z', minus: 'M5 12h14', plus: 'M12 5v14M5 12h14', view: 'M3 5h8v14H3zM13 5h8v14h-8z',
  sound: 'M4 10v4h4l5 4V6l-5 4zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11', pen: 'M4 20l1-5L16 4l4 4L9 19z M14 6l4 4',
  ask: 'M4 5h16v11H11l-5 4v-4H4zM9 9.500h6M9 12.500h4', notes: 'M5 4h14v16H5zM8.500 8.500h7M8.500 12h7M8.500 15.500h4', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01', close: 'M6 6l12 12M18 6L6 18', play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', stop: 'M7 7h10v10H7z',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', edit: 'M4 20l1-5L16 4l4 4L9 19z', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10H9', erase: 'M9 19l-5-5L14 4l6 6-9 9zM9 19h11M9.500 8.500l6 6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2', chart: 'M5 20V11M12 20V4M19 20v-6', save: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  ruler: 'M3 9h18v6H3zM3 5h18M3 19h18', scroll: 'M12 4v15M6 13l6 6 6-6', key: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8', goto: 'M5 4v16M9 12h11M15 7l5 5-5 5', info: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8h.01', app: 'M4 5h16v11H4zM9 20h6M12 8v5M9.500 10.800L12 13.300l2.500-2.500', check: 'M5 12l5 5L20 7'
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name] || ''); s.append(p); return s;
}
const ib = (name, label, onclick, props) => el('button', { type: 'button', class: 'ib', 'aria-label': label, title: label, onclick, ...props }, icon(name));

function toast(msg, action, fn) {
  const t = el('div', { class: 'toast', role: 'status' }, el('span', { text: msg }));
  if (action) t.append(el('button', { type: 'button', text: action, onclick: () => { t.remove(); fn(); } }));
  $('#toasts').append(t); setTimeout(() => t.remove(), action ? 9000 : 4200);
}

/* ---------- capabilities (all optional) ---------- */
/* On an ordinary website there is no Claude: no sync, no Ask Claude, and the browser does the installing. */
const WEB = !window.claude?.use;
const capMemo = {};
function cap(name) {
  if (!capMemo[name]) capMemo[name] = (async () => { try { return (await window.claude?.use?.(name)) || null; } catch { return null; } })();
  return capMemo[name];
}

/* ---------- IndexedDB, with an in-memory stand-in if it is blocked ---------- */
const DB = {
  h: null, mem: { files: new Map(), books: new Map(), marks: new Map(), days: new Map(), kv: new Map() }, persistent: true,
  async open() {
    try {
      this.h = await new Promise((ok, no) => {
        const r = indexedDB.open('book-reader', 1);
        r.onupgradeneeded = () => { for (const s of ['files', 'books', 'days', 'kv']) r.result.createObjectStore(s); r.result.createObjectStore('marks').createIndex('b', 'b'); };
        r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
      });
      navigator.storage?.persist?.().catch(() => {});
    } catch { this.persistent = false; }
  },
  req(store, mode, f) {
    return new Promise((ok, no) => {
      const tx = this.h.transaction(store, mode), r = f(tx.objectStore(store));
      if (mode === 'readonly') { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }
      else { tx.oncomplete = () => ok(r && r.result); tx.onerror = tx.onabort = () => no(tx.error); }
    });
  },
  get(s, k) { return this.h ? this.req(s, 'readonly', o => o.get(k)) : Promise.resolve(this.mem[s].get(k)); },
  put(s, k, v) { return this.h ? this.req(s, 'readwrite', o => o.put(v, k)) : Promise.resolve(void this.mem[s].set(k, v)); },
  del(s, k) { return this.h ? this.req(s, 'readwrite', o => o.delete(k)) : Promise.resolve(void this.mem[s].delete(k)); },
  all(s) { return this.h ? this.req(s, 'readonly', o => o.getAll()) : Promise.resolve([...this.mem[s].values()]); },
  marksOf(b) { return this.h ? this.req('marks', 'readonly', o => o.index('b').getAll(b)) : Promise.resolve([...this.mem.marks.values()].filter(m => m.b === b)); }
};

/* ---------- settings ---------- */
const DEFAULTS = {
  theme: null, bright: 100, warm: 0, font: 'Literata', size: 19, lead: 1.6, width: 34, justify: false, flowMode: null,
  pdfMode: null, pdfFit: null, pdfScale: 1, turn: 'flip', speed: 40, rulerH: 64, ruler: false, voice: '', rate: 1,
  goal: 20, wpm: 230, lang: 'Hindi', sort: 'recent', shelf: 'all', shelves: [], pen: '#e0314b', penW: 3, hl: 'y', dev: ''
};
const S = { ...DEFAULTS };
const saveS = debounce(() => DB.put('kv', 'settings', { ...S }).catch(() => {}), 250);

/* ---------- library state ---------- */
const Lib = {
  books: new Map(), days: new Map(),
  async load() {
    for (const b of await DB.all('books')) this.books.set(b.id, b);
    for (const d of await DB.all('days')) this.days.set(d.id, d);
  },
  list() { return [...this.books.values()].filter(b => !b.del); },
  async saveBook(b, opts = {}) {
    if (!opts.keepTime) b.u = Date.now();
    this.books.set(b.id, b); await DB.put('books', b.id, b);
    if (!opts.local) Sync.push(Sync.bookPath(b.id), Sync.bookBody(b));
  },
  async saveMark(m, opts = {}) {
    if (!opts.keepTime) m.u = Date.now();
    await DB.put('marks', m.id, m);
    if (!opts.local) Sync.push(Sync.markPath(m), m);
  },
  async addTime(sec, pages) {
    const id = dayKey() + '_' + S.dev, d = { ...(this.days.get(id) || { id, d: dayKey(), sec: 0, pages: 0 }) };
    d.sec += sec; d.pages += pages; d.u = Date.now();
    this.days.set(id, d); await DB.put('days', id, d); Sync.push(Sync.dayPath(id), d, 30000);
  },
  perDay() { const m = {}; for (const d of this.days.values()) { (m[d.d] ||= { sec: 0, pages: 0 }); m[d.d].sec += d.sec || 0; m[d.d].pages += d.pages || 0; } return m; },
  streak() {
    const m = this.perDay(), hit = d => (m[dayKey(d)]?.sec || 0) >= S.goal * 60; let n = 0; const d = new Date();
    if (!hit(d)) d.setDate(d.getDate() - 1);
    while (hit(d)) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
};

/* ---------- sync: device is the source of truth, newest change wins ---------- */
const Sync = {
  db: null, uid: null, state: 'local', q: new Map(), busy: false, timer: 0, timerAt: 0, backoff: 0, markSub: null, onstate: () => {}, onbooks: () => {}, onmarks: () => {}, ondays: () => {},
  root() { return 'data/users/' + this.uid; },
  bookPath: id => id, dayPath: id => 'days/d/' + id, markPath: m => m.b + '/m/' + m.id,
  bookBody(b) { const { cover, here, ...r } = b; return JSON.parse(JSON.stringify(r)); },
  set(s) { if (s !== this.state) { this.state = s; this.onstate(s); } },
  async start() {
    const [db, user] = await Promise.all([cap('db'), cap('user')]);
    if (!db || !user) return;
    try { this.uid = await user.id(); } catch { /* signed out */ }
    if (!this.uid) return;
    this.db = db; this.set('syncing');
    this.watch(this.root(), 'books', async (docs, sure) => {
      let changed = false;
      for (const [id, r] of docs) {
        if (!r || !r.id) continue;
        const l = Lib.books.get(id);
        if (!l || (r.u || 0) > (l.u || 0)) {
          const m = { ...r, cover: l?.cover, here: !!l?.here }; if (r.del) m.here = false;
          if (r.del && l?.here) { DB.del('files', id).catch(() => {}); }
          Lib.books.set(id, m); await DB.put('books', id, m); changed = true; this.onbooks(m, l);
        }
      }
      if (sure) for (const b of Lib.books.values()) if ((b.u || 0) > (docs.get(b.id)?.u || 0)) this.push(this.bookPath(b.id), this.bookBody(b));
      if (changed) this.onbooks(null);
    });
    this.watch(this.root() + '/days/d', 'days', async (docs, sure) => {
      for (const [id, r] of docs) { const l = Lib.days.get(id); if (r && (!l || (r.u || 0) > (l.u || 0))) { Lib.days.set(id, { ...r }); await DB.put('days', id, { ...r }); } }
      if (sure) for (const d of Lib.days.values()) if ((d.u || 0) > (docs.get(d.id)?.u || 0)) this.push(this.dayPath(d.id), d);
      this.ondays();
    });
  },
  watch(path, kind, fn) {
    let chain = Promise.resolve();
    try {
      return this.db.collection(path).onSnapshot(s => {
        const docs = new Map(s.docs.map(d => [d.id, d.data()])), sure = !s.metadata.fromCache;
        chain = chain.then(() => fn(docs, sure)).then(() => { if (sure && !this.q.size) this.set('synced'); }).catch(console.error);
      }, e => { console.warn('sync', kind, e.code); this.set('off'); });
    } catch (e) { console.warn(e); this.set('off'); return () => {}; }
  },
  openBook(id) {
    this.closeBook(); if (!this.db) return;
    this.markSub = this.watch(this.root() + '/' + id + '/m', 'marks', async (docs, sure) => {
      const local = new Map((await DB.marksOf(id)).map(m => [m.id, m])); let changed = false;
      for (const [k, r] of docs) { const l = local.get(k); if (r && r.id && (!l || (r.u || 0) > (l.u || 0))) { await DB.put('marks', k, { ...r }); changed = true; } }
      if (sure) for (const m of local.values()) if ((m.u || 0) > (docs.get(m.id)?.u || 0)) this.push(this.markPath(m), m);
      if (changed) this.onmarks(id);
    });
  },
  closeBook() { this.markSub?.(); this.markSub = null; },
  push(path, body, delay = 1200) {
    if (!this.db || this.state === 'off') return;
    this.q.set(path, JSON.parse(JSON.stringify(body))); this.arm(delay);
  },
  arm(delay) {
    const at = Date.now() + delay;
    if (this.timer && this.timerAt <= at) return;
    clearTimeout(this.timer); this.timerAt = at; this.timer = setTimeout(() => { this.timer = 0; this.flush(); }, delay);
  },
  async flush() {
    if (this.busy || !this.db) return; this.busy = true;
    while (this.q.size) {
      const [path, body] = this.q.entries().next().value; this.q.delete(path); this.set('syncing');
      try { await this.db.doc(this.root() + '/' + path).set(body); this.backoff = 0; }
      catch (e) {
        if (e.code === 'unavailable' || e.code === 'resource_exhausted') {
          if (!this.q.has(path)) this.q.set(path, body);
          this.backoff = Math.min(60000, (this.backoff || 2000) * 2); this.busy = false; this.arm(this.backoff); return;
        }
        console.warn('sync write', e.code, e.message);
        if (e.code !== 'invalid_argument' || this.state !== 'synced') { this.set('off'); this.q.clear(); break; }
      }
    }
    this.busy = false; if (this.state === 'syncing') this.set('synced');
  }
};
