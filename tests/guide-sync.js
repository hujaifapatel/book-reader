// Paste in the app's console on a test server: a fresh device receives the guide by sync, then opens it.
(async () => {
  for (const b of Lib.list()) { await DB.del('files', b.id); await DB.del('books', b.id); Lib.books.delete(b.id); }
  const id = await fileId(new File([GUIDE], 'Guide to this reader.txt'));
  const remote = { id, type: 'txt', name: 'Guide to this reader.txt', title: 'Guide to this reader', author: '', size: 1900, shelf: 'reading', frac: .27, loc: { ch: 1, off: 0 }, added: Date.now(), last: Date.now(), u: Date.now() };
  const col = p => ({ onSnapshot(f) { setTimeout(() => f({ docs: p.endsWith('/u1') ? [{ id, data: () => remote }] : [], metadata: { fromCache: false } }), 10); return () => {}; } });
  capMemo.db = Promise.resolve({ collection: col, doc: () => ({ set: async () => {} }) }); capMemo.user = Promise.resolve({ id: async () => 'u1' });
  await Sync.start(); await wait(300); const here = Lib.books.get(id)?.here, shown = $('#hero').innerText;
  $('.bk .open').click(); await wait(1500);
  return { here, shown, opened: !!B?.view, chapter: B?.view?.ch, message: $('#toasts').innerText || (dlg.open ? dlg.innerText : '') };
})()
