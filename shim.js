/* Nakis Portal · Railway köprüsü
   Program Claude'da çalışırken kullandığı window.claude.use('db' | 'assets' | 'downloads')
   arayüzünü burada kendi sunucumuza (PostgreSQL + volume) bağlarız. Programın geri kalanı değişmez. */
(function () {
  'use strict';
  const err = (code, message) => { const e = new Error(message || code); e.code = code; return e; };
  async function req(method, url, body, headers) {
    let r;
    try { r = await fetch(url, { method, credentials: 'same-origin', headers: headers || (body !== undefined ? { 'Content-Type': 'application/json' } : {}), body: body === undefined ? undefined : (headers ? body : JSON.stringify(body)) }); }
    catch (e) { throw err('unavailable', 'Sunucuya ulaşılamadı / Server nicht erreichbar'); }
    if (r.status === 401) { location.href = '/login'; throw err('unauthenticated'); }
    let j = null; try { j = await r.json(); } catch (e) { }
    if (!r.ok) {
      const code = (j && j.code) || (r.status === 403 ? 'permission_denied' : r.status === 413 ? 'too_large' : r.status === 415 ? 'unsupported_type' : r.status >= 500 ? 'unavailable' : 'invalid_argument');
      throw err(code, (j && j.message) || code);
    }
    return j;
  }
  const P = p => encodeURIComponent(p);
  const snap = (id, data) => ({ id, exists: data !== undefined, data: () => data });

  /* Hız 1: açılışta tüm veri tek istekte gelir; ilk yükleme bitene kadar okumalar buradan yapılır */
  let cache = null, cacheP = null;
  const kids = new Map();
  function loadDump() {
    if (!cacheP) cacheP = req('GET', '/api/dump').then(r => { cache = new Map(r.docs);
      r.docs.forEach(([p]) => { const par = p.split('/').slice(0, -1).join('/'); if (!kids.has(par)) kids.set(par, []); kids.get(par).push(p); });
      return cache; }).catch(() => { cache = null; return null; });
    return cacheP;
  }
  const dropCache = () => { cache = null; kids.clear(); cacheP = Promise.resolve(null); };

  /* Hız 2: yazmalar biriktirilip tek istekte gönderilir */
  let queue = [], qTimer = null;
  function enqueue(op) { return new Promise((res, rej) => { queue.push(Object.assign(op, { res, rej })); if (cache) dropCache();
      const big = queue.length >= 400; clearTimeout(qTimer); qTimer = setTimeout(flushQ, big ? 0 : 30); }); }
  async function flushQ() {
    const all = queue; queue = [];
    while (all.length) { const part = []; let size = 0;
      while (all.length && part.length < 400 && size < 8e6) { const o = all.shift(); part.push(o); size += o.data ? JSON.stringify(o.data).length : 50; }
      try { await req('POST', '/api/batch', { ops: part.map(o => ({ op: o.op, path: o.path, data: o.data })) }); part.forEach(o => o.res()); }
      catch (e) { part.forEach(o => o.rej(e)); } }
  }

  function doc(path) {
    return {
      id: path.split('/').pop(),
      async get() {
        if (cache) return snap(path.split('/').pop(), cache.get(path));
        const r = await req('GET', '/api/doc?path=' + P(path)); return snap(path.split('/').pop(), r.exists ? r.data : undefined); },
      set(data) { return enqueue({ op: 'set', path, data }); },
      delete() { return enqueue({ op: 'del', path }); },
    };
  }
  function collection(path) {
    return {
      async get() {
        if (path === 'kv' && !cacheP) await loadDump();
        if (cache) { const docs = (kids.get(path) || []).map(p => snap(p.split('/').pop(), cache.get(p))); return { docs, size: docs.length, empty: !docs.length }; }
        const r = await req('GET', '/api/col?path=' + P(path)); const docs = r.docs.map(d => snap(d.id, d.data)); return { docs, size: docs.length, empty: !docs.length }; },
      doc: id => doc(path + '/' + id),
      onSnapshot(cb, onErr) { // diğer kullanıcıların değişiklikleri: birkaç saniyede bir sorulur
        dropCache(); // ilk yükleme bitti: bundan sonra her okuma sunucudan
        let since = 0, stop = false, t = null;
        const tick = async () => {
          if (stop) return;
          try {
            const r = await req('GET', '/api/changes?path=' + P(path) + '&since=' + since);
            if (since && r.docs.length) cb({ docChanges: () => r.docs.map(d => ({ type: 'modified', doc: snap(d.id, d.data) })), docs: [] });
            since = r.rev || since;
          } catch (e) { if (onErr && e.code !== 'unavailable') onErr(e); }
          t = setTimeout(tick, document.hidden ? 15000 : 4000);
        };
        tick(); return () => { stop = true; clearTimeout(t); };
      },
    };
  }
  const db = { collection, doc };

  const assets = {
    async upload(file, opt) {
      const type = (opt && opt.type) || file.type || 'application/octet-stream';
      return req('POST', '/api/assets', file, { 'Content-Type': type });
    },
    async delete(aid) { await req('DELETE', '/api/assets/' + encodeURIComponent(aid)); },
  };

  const downloads = {
    async save({ filename, data }) {
      const MT = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', pdf: 'application/pdf', html: 'text/html', json: 'application/json', zip: 'application/zip', txt: 'text/plain' };
      const DS = { xlsx: 'Excel', csv: 'CSV', pdf: 'PDF', html: 'HTML', json: 'JSON', zip: 'ZIP', txt: 'Text' };
      filename = String(filename || 'download'); const ext = (filename.match(/\.([a-z0-9]{2,5})$/i) || [])[1]; const ex = ext ? ext.toLowerCase() : '';
      let blob = data instanceof Blob ? data : new Blob([data == null ? '' : data], { type: MT[ex] || 'application/octet-stream' });
      if (MT[ex] && blob.type !== MT[ex]) blob = new Blob([blob], { type: MT[ex] });
      // uzantı her zaman korunur: Kaydet penceresine dosya türü verilir (Windows uzantıyı kendisi ekler)
      const pickOpt = { suggestedName: filename };
      if (MT[ex]) { pickOpt.types = [{ description: DS[ex], accept: { [MT[ex]]: ['.' + ex] } }]; pickOpt.excludeAcceptAllOption = true; }
      // 1) Chrome / Edge: «Farklı kaydet» penceresi (nereye kaydedileceğini sorar)
      if (window.showSaveFilePicker) {
        try {
          const h = await window.showSaveFilePicker(pickOpt);
          const w = await h.createWritable(); await w.write(blob); await w.close();
          return { status: 'saved' };
        } catch (e) { if (e && e.name === 'AbortError') throw err('declined'); /* izin yoksa normal indirmeye geç */ }
      }
      // 2) normal indirme
      const u = URL.createObjectURL(blob); const a = document.createElement('a');
      a.href = u; a.download = filename || 'download'; a.setAttribute('data-np-native', '1'); a.style.display = 'none';
      document.body.appendChild(a); (HTMLAnchorElement.prototype.__npRawClick || HTMLAnchorElement.prototype.click).call(a);
      setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 60000);
      return { status: 'saved' };
    },
  };

  // Programın link.click() yakalamasından önce gerçek click'i sakla
  HTMLAnchorElement.prototype.__npRawClick = HTMLAnchorElement.prototype.click;

  const NS = { db, assets, downloads };
  window.claude = { use: async name => { if (NS[name]) return NS[name]; throw err('unsupported', name); } };
  window.NP_RAILWAY = true;

  // Çıkış: sunucu oturumunu da kapat
  let tries = 0; const hook = setInterval(() => {
    if (typeof window.logout === 'function' && !window.logout.__np) {
      const f = () => { try { sessionStorage.removeItem('nakis_oturum_v1'); } catch (e) { } location.href = '/logout'; }; f.__np = true; window.logout = f; clearInterval(hook);
    } else if (++tries > 600) clearInterval(hook);
  }, 500);
})();

/* Sürüm: her güncellemede sorar ve ne değiştiğini kısa notla gösterir; sağ altta sürüm saati */
(function () {
  'use strict';
  const de = () => { try { const v = localStorage.getItem('nakis_dil_v1'); return (v ? v : document.documentElement.lang) === 'de'; } catch (e) { return false; } }; /* programın kendi dil ayarı (TR/DE) */
  const SEEN = 'np_seen_ver', SEEN_ID = 'np_seen_note';
  const lsG = k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, lsS = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let cur = null, open = false, later = 0;
  const fmt = iso => { try { return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  function badge(at) {
    let b = document.getElementById('npVer');
    /* 03.12.: sürüm üst çubukta (kullanıcı adının solunda), belirgin ve hiçbir düğmenin üstüne binmez */
    if (!b) { b = document.createElement('span'); b.id = 'npVer'; b.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font:700 12px system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.22);border:1px solid rgba(255,255,255,.35);padding:4px 10px;border-radius:999px;white-space:nowrap;margin:0 8px;pointer-events:none'; }
    const place = () => { const h = document.querySelector('header'); if (!h) return; if (b.parentNode === h || (b.parentNode && h.contains(b.parentNode))) return; const lo = [...h.querySelectorAll('button,a')].find(x => /Çıkış|Abmelden|Logout/i.test(x.textContent || '')); const us = lo && lo.previousElementSibling; (us || lo) ? (us || lo).before(b) : h.appendChild(b); };
    place(); if (!b.__p) b.__p = setInterval(place, 1500);
    b.textContent = '🕒 ' + (de() ? 'Version ' : 'Sürüm ') + fmt(at);
    const adm = () => { try { return typeof me !== 'undefined' && !!me && String(me.u || '').trim().toLowerCase() === 'admin'; } catch (e) { return false; } };
    const vis = () => { b.style.display = adm() ? '' : 'none'; }; vis(); if (!b.__t) b.__t = setInterval(vis, 1000);
  }
  /* 14.12. (Sedat): notlar en yeniden eskiye sıralanır; «görüldü» en yeni notun tarihidir (eskiden listenin ilk notu alınıyordu – eski notlar her seferinde yeniden çıkıyordu) */
  const srt = notes => (notes || []).filter(x => x && x.id).slice().sort((a, b) => String(b.id).localeCompare(String(a.id)));
  const newNotes = notes => { const s = lsG(SEEN_ID) || ''; const L = srt(notes), n = L.filter(x => !s || String(x.id) > s); return n.length ? n.slice(0, 6) : (s ? [] : L.slice(0, 1)); };
  function card(title, notes, btns, onX) {
    if (open) return; open = true;
    const d = document.createElement('div'); d.id = 'npNewVer';
    d.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483001;background:#fff;color:#1d2733;font:14px system-ui,sans-serif;padding:14px 16px;border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.28);border-top:4px solid #1f6feb;width:min(520px,92vw);max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;box-sizing:border-box';
    const L = de() ? 'de' : 'tr';
    /* 11.12.: telefonda uzun notlarda «Tamam» düğmesi ekran dışında kalıyordu – liste kendi içinde kayar, düğmeler hep görünür, ✕ ile de kapanır */
    d.innerHTML = `<div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:6px;flex:0 0 auto"><div style="font-weight:700;font-size:15px;flex:1">${title}</div><button data-x="1" aria-label="x" style="border:0;background:#eef2f7;border-radius:8px;width:30px;height:30px;font-size:16px;line-height:1;cursor:pointer;flex:0 0 auto">✕</button></div>`
      + (notes.length ? `<ul style="margin:4px 0 10px 18px;padding:0 4px 0 0;color:#374151;overflow:auto;flex:1 1 auto;min-height:0;-webkit-overflow-scrolling:touch">${notes.map(n => `<li style="margin:3px 0">${esc(n[L] || n.tr)} <span style="color:#9aa3ae;font-size:11px">${esc(n.id)}</span></li>`).join('')}</ul>` : '')
      + `<div style="display:flex;gap:8px;justify-content:flex-end;flex:0 0 auto;padding-top:6px;border-top:1px solid #eef1f5">${btns.map((b, i) => `<button data-i="${i}" style="border:0;border-radius:8px;padding:7px 14px;font-weight:700;cursor:pointer;${b.main ? 'background:#1f6feb;color:#fff' : 'background:#eef2f7;color:#1d2733'}">${esc(b.t)}</button>`).join('')}</div>`;
    d.addEventListener('click', e => { if (e.target.closest('button[data-x]')) { d.remove(); open = false; const nb = btns.find(b => !b.main) || btns[0]; const f = onX || (nb && nb.f); f && f(); return; } const b = e.target.closest('button[data-i]'); if (!b) return; const f = btns[+b.dataset.i].f; d.remove(); open = false; f && f(); });
    document.body.appendChild(d);
  }
  async function waitSaved() { try { if (window.npSyncState) for (let i = 0; i < 40 && (window.npSyncState().dirty.length || window.npSyncState().pushing); i++) await new Promise(r => setTimeout(r, 250)); } catch (e) { } }
  function markSeen(j) { lsS(SEEN, j.v); const L = srt(j.notes); if (L[0]) lsS(SEEN_ID, String(L[0].id)); }
  async function check() {
    try {
      const r = await fetch('/api/version', { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) return;
      const j = await r.json();
      if (cur == null) { // sayfa açılışı
        cur = j.v; badge(j.at);
        if (lsG(SEEN) !== j.v) { const n = newNotes(j.notes);
          if (lsG(SEEN) == null && !n.length) { markSeen(j); return; }
          /* 11.12. (Sedat): uzun notlar birkaç seferde – her pencerede en fazla 2 not, «Devam» ile sonrakiler */
          const P = []; for (let i = 0; i < n.length; i += 2) P.push(n.slice(i, i + 2)); if (!P.length) P.push([]);
          const show = k => card('✅ ' + (de() ? 'Programm wurde aktualisiert' : 'Program güncellendi') + (P.length > 1 ? ` (${k + 1}/${P.length})` : ''), P[k],
            k < P.length - 1 ? [{ t: (de() ? 'Weiter' : 'Devam') + ' ›', main: true, f: () => setTimeout(() => show(k + 1), 50) }] : [{ t: de() ? 'OK' : 'Tamam', main: true, f: () => markSeen(j) }], () => markSeen(j));
          show(0); }
        return;
      }
      if (j.v !== cur && Date.now() > later) card('🔄 ' + (de() ? 'Neue Version ist bereit – jetzt neu laden?' : 'Yeni sürüm hazır – şimdi yenilensin mi?'), (nn => nn.length > 2 ? nn.slice(0, 2).concat([{ id: '', tr: '+ ' + (nn.length - 2) + ' değişiklik daha – yenileyince gösterilir', de: '+ ' + (nn.length - 2) + ' weitere Änderungen – nach dem Neuladen' }]) : nn)(newNotes(j.notes)),
        [{ t: de() ? 'Später (10 Min.)' : 'Sonra (10 dk)', f: () => { later = Date.now() + 600000; } },
         { t: de() ? 'Neu laden' : 'Yenile', main: true, f: async () => { markSeen(j); await waitSaved(); location.reload(); } }]);
    } catch (e) { }
  }
  const start = () => { check(); setInterval(() => { if (!document.hidden && !open) check(); }, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden && !open) check(); }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();


/* Hata göstergesi: bir işlem hata verirse ekranın altında kısa bir kırmızı not çıkar (sessizce bozulmasın) */
(function () {
  let last = '', t = null;
  function show(msg) {
    msg = String(msg || '').slice(0, 220); if (!msg || msg === last) return; last = msg;
    let d = document.getElementById('npErr');
    if (!d) { d = document.createElement('div'); d.id = 'npErr'; d.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:2147483003;background:#c62828;color:#fff;font:13px system-ui,sans-serif;padding:8px 14px;border-radius:9px;box-shadow:0 8px 20px rgba(0,0,0,.25);max-width:90vw;cursor:pointer'; d.onclick = () => { d.remove(); last = ''; }; document.body.appendChild(d); }
    d.textContent = '⚠ ' + msg; clearTimeout(t); t = setTimeout(() => { d.remove(); last = ''; }, 12000);
  }
  const ok = m => m && !/ResizeObserver|Script error|NpDialogPending|unauthenticated|declined/i.test(m);
  window.addEventListener('error', e => { const m = e && (e.message || (e.error && e.error.message)); if (ok(m)) show(m); });
  window.addEventListener('unhandledrejection', e => { const r = e && e.reason, m = r && (r.message || r.code || String(r)); if (ok(m)) show(m); });
})();
