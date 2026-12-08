/* NakisPanel · modül köprüsü
   Claude'daki sayfaların kullandığı claude.use('db' | 'user' | 'assets' | 'downloads')
   arayüzünü portal sunucusuna bağlar. Sayfaların kendi kodu değişmez. */
(function () {
  'use strict';
  const C = window.__NP_MOD || {};
  const BASE = '/api/m/' + C.mod;
  /* Sevkiyat: düzenleme yetkisi olmayanlar Bölge görünümünde (müşteri listesi + ürün siparişleri) açar */
  if (C.mod === 'sevk' && !C.edit && location.hash !== '#bolge') { try { history.replaceState(null, '', location.pathname + location.search + '#bolge'); } catch (e) { location.hash = '#bolge'; } }
  const err = (code, message) => { const e = new Error(message || code); e.code = code; return e; };
  async function req(method, url, body, headers) {
    let r;
    try {
      r = await fetch(url, { method, credentials: 'same-origin', cache: 'no-store',
        headers: headers || (body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        body: body === undefined ? undefined : (headers ? body : JSON.stringify(body)) });
    } catch (e) { throw err('unavailable', 'Sunucuya ulaşılamadı / Server nicht erreichbar'); }
    if (r.status === 401) { location.href = '/login'; throw err('unauthenticated'); }
    let j = null; try { j = await r.json(); } catch (e) { }
    if (!r.ok) throw err((j && j.code) || (r.status === 403 ? 'permission_denied' : r.status === 413 ? 'too_large' : r.status === 415 ? 'unsupported_type' : 'unavailable'));
    return j;
  }
  const Q = p => encodeURIComponent(p);
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const docSnap = (id, data, ref) => ({ id, ref, exists: data !== undefined, metadata: { fromCache: false, hasPendingWrites: false },
    data: () => clone(data), get: f => data === undefined ? undefined : String(f).split('.').reduce((o, k) => o == null ? undefined : o[k], data) });
  const qSnap = docs => ({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false },
    forEach: f => docs.forEach(f), docChanges: () => docs.map((d, i) => ({ type: 'added', doc: d, oldIndex: -1, newIndex: i })) });

  /* değişiklik takibi: birkaç saniyede bir sorulur; kendi yazımızdan sonra hemen */
  const subs = new Set();
  const kick = () => setTimeout(() => subs.forEach(f => f()), 30);
  function watch(load, cb, onErr) {
    let stop = false, last = null, t = null, busy = false;
    const tick = async () => {
      if (stop || busy) return; busy = true; clearTimeout(t);
      try { const v = await load(); const s = JSON.stringify(v.key); if (s !== last) { last = s; cb(v.snap); } }
      catch (e) { if (onErr && e.code !== 'unavailable') onErr(e); }
      busy = false; if (!stop) t = setTimeout(tick, document.hidden ? 20000 : 5000);
    };
    subs.add(tick); tick();
    return () => { stop = true; clearTimeout(t); subs.delete(tick); };
  }

  function doc(path) {
    const id = path.split('/').pop();
    const ref = {
      id, path,
      async get() { const r = await req('GET', BASE + '/doc?path=' + Q(path)); return docSnap(id, r.exists ? r.data : undefined, ref); },
      async set(data, opt) { await req('PUT', BASE + '/doc?path=' + Q(path) + (opt && opt.merge ? '&merge=1' : ''), data); kick(); },
      async update(data) { await req('PUT', BASE + '/doc?path=' + Q(path) + '&merge=1&must=1', data); kick(); },
      async delete() { await req('DELETE', BASE + '/doc?path=' + Q(path)); kick(); },
      onSnapshot(cb, onErr) {
        return watch(async () => { const r = await req('GET', BASE + '/doc?path=' + Q(path)); const d = r.exists ? r.data : undefined; return { key: d === undefined ? null : d, snap: docSnap(id, d, ref) }; }, cb, onErr);
      },
      collection: sub => collection(path + '/' + sub),
    };
    return ref;
  }
  const OPS = {
    '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b,
    'in': (a, b) => (b || []).includes(a), 'not-in': (a, b) => !(b || []).includes(a), 'array-contains': (a, b) => Array.isArray(a) && a.includes(b),
  };
  function collection(path, qs) {
    qs = qs || { w: [], o: [], l: null };
    const fld = (d, f) => String(f).split('.').reduce((o, k) => o == null ? undefined : o[k], d);
    const apply = docs => {
      let out = docs.filter(x => qs.w.every(([f, op, v]) => (OPS[op] || (() => true))(fld(x.data, f), v)));
      if (qs.o.length) out.sort((a, b) => { for (const [f, dir] of qs.o) { const x = fld(a.data, f), y = fld(b.data, f); if (x < y) return dir === 'desc' ? 1 : -1; if (x > y) return dir === 'desc' ? -1 : 1; } return 0; });
      if (qs.l != null) out = out.slice(0, qs.l);
      return out;
    };
    const load = async () => {
      const r = await req('GET', BASE + '/col?path=' + Q(path));
      const list = apply(r.docs);
      return { key: list, snap: qSnap(list.map(x => docSnap(x.id, x.data, doc(path + '/' + x.id)))) };
    };
    const api = {
      id: path.split('/').pop(), path,
      doc: id => doc(path + '/' + (id || Math.random().toString(36).slice(2, 12) + Date.now().toString(36))),
      async add(data) { const d = api.doc(); await d.set(data); return d; },
      async get() { return (await load()).snap; },
      onSnapshot(cb, onErr) { return watch(load, cb, onErr); },
      where: (f, op, v) => collection(path, { w: qs.w.concat([[f, op, v]]), o: qs.o, l: qs.l }),
      orderBy: (f, dir) => collection(path, { w: qs.w, o: qs.o.concat([[f, dir || 'asc']]), l: qs.l }),
      limit: n => collection(path, { w: qs.w, o: qs.o, l: n }),
    };
    return api;
  }
  const db = Object.freeze({ collection, doc });

  const nameOf = id => (!id || /^u_/.test(id)) ? '' : String(id).charAt(0).toLocaleUpperCase('tr') + String(id).slice(1);
  const user = Object.freeze({
    id: async () => C.u, me: async () => ({ id: C.u, name: nameOf(C.u) }),
    isOwner: async () => !!C.edit, canEdit: async () => !!C.edit,
    can: async n => n === 'data.write' ? !!C.edit : null,
    profiles: async ids => { const o = {}; (ids || []).forEach(i => { o[i] = { id: i, name: nameOf(i) }; }); return o; },
    search: async () => [],
  });

  const assets = Object.freeze({
    async upload(file, opt) {
      const type = (opt && opt.type) || file.type || 'application/octet-stream';
      const r = await req('POST', '/api/assets', file, { 'Content-Type': type });
      return Object.assign({}, r, { url: '/_blob/' + r.id });
    },
    async delete(aid) { await req('DELETE', '/api/assets/' + encodeURIComponent(aid)); },
    url: aid => '/_blob/' + aid,
  });

  const downloads = Object.freeze({
    async save({ filename, data, mimeType }) {
      const blob = data instanceof Blob ? data : new Blob([data == null ? '' : data], { type: mimeType || 'application/octet-stream' });
      const u = URL.createObjectURL(blob); const a = document.createElement('a');
      a.href = u; a.download = filename || 'download'; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 60000);
      return { status: 'saved' };
    },
  });

  const NS = { db, user, assets, downloads };
  window.claude = Object.freeze({ use: async name => NS[name] || null });

  /* sayfa yüklendikten sonra: çıkış düğmeleri portala döner, köşede «← NakisPanel» */
  window.__NP_TAIL = function () {
    const home = () => { location.href = '/'; };
    ['logout', 'ptOut', 'logoutBtn'].forEach(id => { const b = document.getElementById(id); if (b) { b.onclick = home; b.textContent = '← NakisPanel'; } });
    /* kim giriş yaptı? (sağ altta küçük etiket) */
    const who = document.createElement('div');
    who.textContent = '👤 ' + (C.u || '?') + (C.regions ? ' · ' + C.regions.join(', ') : ' · tüm Bölgeler');
    who.style.cssText = 'position:fixed;right:max(14px,env(safe-area-inset-right,0px));bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:2147483000;background:rgba(15,23,36,.85);color:#fff;font:600 12px system-ui,sans-serif;padding:6px 12px;border-radius:999px;pointer-events:none';
    document.body.appendChild(who);
    /* 08.12.: üç sayfada aynı: altta ortada «← Geri» + «⌂ Ana sayfa»; Ana sayfa → Bölge ekranı (admin: Bölge Kullanıcıları) */
    const ph = document.getElementById('ptBack'); if (ph) ph.style.display = 'none';
    document.querySelectorAll('.nf-home').forEach(x => { x.style.display = 'none'; });
    const goHome = () => { location.href = (String(C.u || '').toLowerCase() === 'admin') ? '/#bolge' : '/'; };
    const bar = document.createElement('div'); bar.id = 'npModBar';
    bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147483000;display:flex;gap:10px;padding:8px;background:rgba(255,255,255,.92);border:1px solid #e3e8f0;border-radius:999px;box-shadow:0 6px 20px rgba(15,23,42,.18);backdrop-filter:blur(6px)';
    const mk = (txt, fn, red) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.onclick = e => { e.preventDefault(); fn(); };
      b.style.cssText = 'border:0;border-radius:999px;padding:10px 20px;font:700 14px/1 Montserrat,system-ui,sans-serif;cursor:pointer;' + (red ? 'background:linear-gradient(135deg,#e32a31,#b5121a);color:#fff' : 'background:#fff;color:#1e293b;border:2px solid #cbd3df'); return b; };
    bar.appendChild(mk('← Geri', () => { if (history.length > 1) history.back(); else goHome(); }, false));
    bar.appendChild(mk('⌂ Ana sayfa', goHome, true));
    document.body.appendChild(bar);
    /* alttaki çubuk hiçbir yazının üstüne binmesin: sayfanın altına boşluk */
    const pad = document.createElement('style'); pad.textContent = 'body{padding-bottom:90px!important}'; document.head.appendChild(pad);
    if (C.mod === 'opos' && !location.hash) { /* doğrudan konsola */ const b = document.getElementById('ptAcik'); if (b) b.click(); }
  };
})();
