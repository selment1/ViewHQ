// ローカル版：町の画面が使う claude.use('db') / claude.use('user') を、社内サーバーにつなぐ
(function () {
  'use strict';
  let DOCS = {}, loaded = false, ME = null;
  const subs = new Set();
  const clone = v => JSON.parse(JSON.stringify(v));
  const err = (code, message) => Object.assign(new Error(message || code), { code });

  async function api(url, payload) {
    const r = await fetch(url, payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {});
    if (r.status === 401) { location.href = '/login.html'; throw err('revoked'); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 403 && j.code === 'must_change_password') { location.href = '/settings.html#password'; throw err('revoked'); }
    if (!r.ok) throw err(j.code || 'invalid_argument', j.error);
    return j;
  }
  let fetching = null, again = false;
  async function refresh() {
    if (fetching) { again = true; return fetching; }
    fetching = (async () => {
      do { again = false; const j = await api('/api/data'); DOCS = j.docs || {}; loaded = true; for (const s of subs) s.run(); } while (again);
    })().finally(() => { fetching = null; });
    return fetching;
  }
  function stream() {
    const es = new EventSource('/api/stream');
    let t = null;
    es.addEventListener('change', () => { clearTimeout(t); t = setTimeout(refresh, 120); });
    es.onerror = () => { es.close(); setTimeout(stream, 3000); };
  }

  const snapDoc = (id, data) => ({ id, exists: data !== undefined, data: () => (data === undefined ? undefined : clone(data)), metadata: { fromCache: false, hasPendingWrites: false } });
  function queryDocs(coll, q) {
    const pre = coll + '/';
    let list = Object.keys(DOCS).filter(k => k.startsWith(pre) && k.split('/').length === 2).map(k => ({ id: k.slice(pre.length), d: DOCS[k] }));
    for (const [f, op, v] of q.where) list = list.filter(x => { const a = x.d[f]; return op === '==' ? a === v : op === '!=' ? a !== v : op === '<' ? a < v : op === '<=' ? a <= v : op === '>' ? a > v : op === '>=' ? a >= v : op === 'in' ? v.includes(a) : op === 'not-in' ? !v.includes(a) : op === 'array-contains' ? Array.isArray(a) && a.includes(v) : true; });
    if (q.order) { const [f, dir] = q.order, s = dir === 'desc' ? -1 : 1; list.sort((a, b) => { const x = a.d[f], y = b.d[f]; if (x === undefined && y === undefined) return 0; if (x === undefined) return 1; if (y === undefined) return -1; return (x > y ? 1 : x < y ? -1 : 0) * s; }); }
    else list.sort((a, b) => (a.id > b.id ? 1 : -1));
    if (q.limit) list = list.slice(0, q.limit);
    return list;
  }
  async function write(op, path, data) { const j = await api('/api/write', { op, path, data }); try { await refresh(); } catch (e) {} return j; }

  function docRef(path) {
    const parts = path.split('/');
    if (parts.length !== 2) throw new TypeError('ローカル版の文書の場所は「コレクション/ID」の形にしてください: ' + path);
    const id = parts[1];
    return {
      id, path,
      get: async () => { if (!loaded) await refresh(); return snapDoc(id, DOCS[path]); },
      set: d => write('set', path, d),
      update: d => write('update', path, d),
      delete: () => write('delete', path),
      acquire: async () => ({ acquired: true }),
      onSnapshot(next) {
        let last;
        const s = { run() { const d = DOCS[path], k = JSON.stringify(d); if (k === last) return; last = k; next(snapDoc(id, d)); } };
        subs.add(s); if (loaded) s.run();
        return () => subs.delete(s);
      },
      collection() { throw new TypeError('ローカル版ではサブコレクションは使えません'); }
    };
  }
  function collRef(coll, q) {
    q = q || { where: [], order: null, limit: 0 };
    const self = {
      path: coll,
      where: (f, op, v) => collRef(coll, { ...q, where: q.where.concat([[f, op, v]]) }),
      orderBy: (f, dir) => collRef(coll, { ...q, order: [f, dir || 'asc'] }),
      limit: n => collRef(coll, { ...q, limit: n }),
      doc: id => docRef(coll + '/' + (id || Math.random().toString(36).slice(2, 12))),
      add: async d => { const j = await write('add', coll, d); return docRef(coll + '/' + j.id); },
      get: async () => { if (!loaded) await refresh(); return makeSnap(queryDocs(coll, q), new Map()); },
      onSnapshot(next) {
        let prev = null;
        const s = { run() {
          const list = queryDocs(coll, q), key = JSON.stringify(list);
          if (prev && prev.key === key) return;
          const snap = makeSnap(list, prev ? prev.map : null);
          prev = { key, map: new Map(list.map(x => [x.id, JSON.stringify(x.d)])) };
          next(snap);
        } };
        subs.add(s); if (loaded) s.run();
        return () => subs.delete(s);
      }
    };
    return self;
  }
  function makeSnap(list, prevMap) {
    const docs = list.map(x => snapDoc(x.id, x.d));
    return {
      docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false },
      docChanges() {
        if (!prevMap) return docs.map((doc, i) => ({ type: 'added', doc, oldIndex: -1, newIndex: i }));
        const out = [], seen = new Set();
        docs.forEach((doc, i) => { seen.add(doc.id); const was = prevMap.get(doc.id); if (was === undefined) out.push({ type: 'added', doc, oldIndex: -1, newIndex: i }); else if (was !== JSON.stringify(list[i].d)) out.push({ type: 'modified', doc, oldIndex: i, newIndex: i }); });
        for (const [id, d] of prevMap) if (!seen.has(id)) out.push({ type: 'removed', doc: snapDoc(id, JSON.parse(d)), oldIndex: 0, newIndex: -1 });
        return out;
      }
    };
  }

  const db = { doc: docRef, collection: c => collRef(c) };
  const ready = (async () => {
    const me = await api('/api/me');
    ME = me; window.TOWN_ME = me;
    await refresh(); stream();
  })();
  const user = {
    can: async () => true,
    canEdit: async () => { await ready; return !!ME.position.perms.members_manage; },
    isOwner: async () => { await ready; return ME.position.id === 'owner'; },
    id: async () => { await ready; return ME.account.id; },
    me: async () => { await ready; return { id: ME.account.id, name: ME.account.name }; },
    profiles: async ids => Object.fromEntries((ids || []).map(i => [i, { name: '' }]))
  };
  window.claude = { use: async name => { await ready; return name === 'db' ? db : name === 'user' ? user : null; } };
})();
