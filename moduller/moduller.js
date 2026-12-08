/* NakisPanel · Ahmet modülleri (OPOS-Konsole + Bölge Hedef Raporu)
   server.js içinde tek satırla bağlanır:
     require('./moduller/moduller')(app, { pool, express, cleanPath, uKey, findFile });
   (giriş kontrolünden SONRA, /api/col /api/doc rotalarından ÖNCE)
   Veriler aynı PostgreSQL "docs" tablosunda, "m/<modül>/..." yolunda durur. */
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = function install(app, { pool, express, cleanPath, uKey, findFile, bolgeOf }) {
  const DIR = __dirname;
  const MODS = { opos: 'opos.html', hedef: 'hedef.html', sevk: 'sevk.html' };
  const NOTE_COL = { opos: 'shared/notes/bolge', hedef: 'shared/notes/sube', sevk: null };
  const parentOf = p => p.split('/').slice(0, -1).join('/');
  const normReg = s => String(s || '').trim().toUpperCase();

  /* ---------- erişim ---------- */
  function cfg() { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'erisim.json'), 'utf8')); } catch (e) { return {}; } }
  function access(user, mod) {
    const c = cfg(), k = uKey(user && user.u), L = a => (a || []).map(uKey);
    if (!k) return null;
    /* 08.12.: panelde açılan «Bölge Kullanıcıları» → OPOS + Bölge Hedef + Sevkiyat Planı: veri yükleyici, bütün bölgeler */
    const pb = typeof bolgeOf === 'function' ? bolgeOf(k) : null;
    if (pb) { return { u: k, edit: true, regions: null }; }   /* veri yükler; bölgeye göre dağılım özel kullanıcılarda (erisim.json) */
    const own = c.moduller && c.moduller[mod] && c.moduller[mod].duzenle;
    /* modüle özel düzenleyici (ör. sevk → mustafa): paneldeki «sadece görür» ayarından bağımsız */
    const edit = own ? L(own).includes(k) : (L(c.duzenle).includes(k) && !(user && user.ro));
    if (edit || L(c.tam).includes(k)) return { u: k, edit, regions: null };
    const b = Object.entries(c.bolge || {}).find(([n]) => uKey(n) === k);
    if (b) return { u: k, edit: false, regions: [].concat(b[1]).map(normReg) };
    if (c.digerleri === 'hepsi') return { u: k, edit: false, regions: null };
    return null;
  }

  /* ---------- Bölge filtresi (sadece kendi Bölge'sini gören kullanıcılar için) ---------- */
  const pick2 = (obj, f) => { const o = {}; Object.keys(obj || {}).forEach(k => { if (f(k)) o[k] = obj[k]; }); return o; };
  const pick = (obj, regs) => { const o = {}; Object.keys(obj || {}).forEach(k => { if (regs.includes(normReg(k))) o[k] = obj[k]; }); return o; };
  function filterDoc(mod, rel, data, regs, ctx) {
    if (!regs) return data;
    const seg = rel.split('/'), id = seg[seg.length - 1], col = seg.slice(0, -1).join('/');
    if (col === NOTE_COL[mod]) return regs.includes(normReg(id)) ? data : undefined;
    if (mod === 'opos') {
      if (col === 'bolge') return regs.includes(normReg(id)) ? data : undefined;
      if (col === 'berichte') {
        const items = (data.items || []).filter(i => regs.includes(normReg(i.code)));
        return Object.assign({}, data, { items, count: items.length, total: Math.round(items.reduce((s, i) => s + (+i.borc || 0), 0) * 100) / 100 });
      }
      return undefined;
    }
    if (mod === 'sevk') {
      if (rel === 'turraporu/meta') {
        const customers = {}; Object.entries(data.customers || {}).forEach(([n, x]) => { if (regs.includes(normReg(x && x.bolge))) customers[n] = x; });
        return Object.assign({}, data, { customers });
      }
      if (/^turraporu\/d-/.test(rel)) {
        const rows = (data.rows || []).filter(r => regs.includes(normReg(r.bolge)));
        const ids = new Set(rows.map(r => r.tourId));
        return Object.assign({}, data, { rows, tours: (data.tours || []).filter(t => ids.has(t.id)) });
      }
      if (/^turraporu\/urun-/.test(rel)) {
        const keep = n => ctx && ctx.cust && regs.includes(normReg((ctx.cust[n] || {}).bolge));
        return Object.assign({}, data, { orders: pick2(data.orders, keep), names: pick2(data.names, keep) });
      }
      return undefined;
    }
    if (mod === 'hedef') {
      if (rel === 'config/regionen') return Object.assign({}, data, { list: (data.list || []).filter(r => regs.includes(normReg(r))) });
      if (col === 'ziele') return Object.assign({}, data, { regions: pick(data.regions, regs) });
      if (col === 'vereinziele') return regs.includes(normReg(id)) ? data : undefined;
      if (col === 'monate') return Object.assign({}, data, { regions: pick(data.regions, regs), vereine: pick(data.vereine, regs) });
      if (col === 'uploads') { const rows = (data.rows || []).filter(r => regs.includes(normReg(r.region))); return rows.length ? Object.assign({}, data, { rows }) : undefined; }
      return undefined;
    }
    return undefined;
  }
  function canWriteRel(mod, a, rel) {
    if (a.edit) return true;
    const seg = rel.split('/'), id = seg[seg.length - 1], col = seg.slice(0, -1).join('/');
    if (!NOTE_COL[mod] || col !== NOTE_COL[mod]) return false;            // diğerleri sadece not yazar
    return !a.regions || a.regions.includes(normReg(id));
  }
  function deepMerge(a, b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return b;
    const o = (a && typeof a === 'object' && !Array.isArray(a)) ? Object.assign({}, a) : {};
    Object.keys(b).forEach(k => { o[k] = deepMerge(o[k], b[k]); });
    return o;
  }

  /* ---------- Osman'ın genel veri API'si "m/" yollarına dokunamaz ---------- */
  const isM = p => /^m(\/|$)/.test(String(p || ''));
  app.use(['/api/col', '/api/doc', '/api/changes'], (req, res, next) => isM(req.query.path) ? res.status(403).json({ code: 'permission_denied' }) : next());
  app.use('/api/batch', express.json({ limit: '60mb' }), (req, res, next) => {
    const ops = req.body && req.body.ops;
    if (Array.isArray(ops) && ops.some(o => o && isM(o.path))) return res.status(403).json({ code: 'permission_denied' });
    next();
  });

  /* ---------- NakisPanel ana sayfasına menü düğmeleri ---------- */
  let idx = { m: 0, f: '', s: '' };
  app.get(['/', '/index.html'], (req, res, next) => {
    try {
      const f = findFile('public', 'index.html'); const st = fs.statSync(f);
      if (st.mtimeMs !== idx.m || f !== idx.f) {
        let s = fs.readFileSync(f, 'utf8'); const tag = '<script src="/m/menu.js" defer></script>';
        const i = s.lastIndexOf('</body>'); s = i >= 0 ? s.slice(0, i) + tag + s.slice(i) : s + tag;
        idx = { m: st.mtimeMs, f, s };
      }
      res.setHeader('Cache-Control', 'no-cache'); res.type('html').send(idx.s);
    } catch (e) { next(); }
  });
  app.get('/m/menu.js', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.type('application/javascript').sendFile(path.join(DIR, 'menu.js')); });
  app.get('/m/shim.js', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.type('application/javascript').sendFile(path.join(DIR, 'shim.js')); });

  /* ---------- modül sayfaları ---------- */
  const pages = {};
  function page(mod) {
    const f = path.join(DIR, MODS[mod]); const st = fs.statSync(f);
    if (pages[mod] && pages[mod].m === st.mtimeMs) return pages[mod].s;
    let s = fs.readFileSync(f, 'utf8');
    if (mod === 'opos') {
      s = s.replace('const CODES=["B1","B2","B3","B4","B5","B6","B7"]', 'const CODES=(window.__NP_MOD&&window.__NP_MOD.regions)||["B1","B2","B3","B4","B5","B6","B7"]');
      s = s.replace(/href="https:\/\/claude\.ai\/artifact\/[A-Za-z0-9]+#hedef" target="_blank" rel="noopener"/, 'href="/m/hedef"');
    }
    if (mod === 'opos') s = s.replace(/href="https:\/\/claude\.ai\/artifact\/[A-Za-z0-9]+#bolge" target="_blank" rel="noopener"/, 'href="/m/sevk"');
    if (mod === 'sevk') s = s.replace(/a\.href="https:\/\/claude\.ai\/artifact\/[A-Za-z0-9]+";\s*a\.target="_top";/, 'a.href="/";');
    pages[mod] = { m: st.mtimeMs, s }; return s;
  }
  const esc = v => JSON.stringify(v).replace(/</g, '\\u003c');
  app.get('/m/:mod', (req, res) => {
    const mod = req.params.mod; if (!MODS[mod]) return res.status(404).send('Yok / Nicht gefunden');
    const a = access(req.user, mod); if (!a) return res.status(403).type('html').send('<meta charset=utf8><p style="font:16px system-ui;padding:40px">Bu sayfaya erişiminiz yok. / Kein Zugriff.<br><a href="/">← NakisPanel</a></p>');
    let s = page(mod);
    const head = `<script>window.__NP_MOD=${esc({ mod, u: a.u, edit: a.edit, regions: a.regions })}</script><script src="/m/shim.js"></script>`;
    const m = s.match(/<meta charset=[^>]*>/i);
    s = m ? s.replace(m[0], m[0] + head) : head + s;
    const tail = '<script>window.__NP_TAIL&&window.__NP_TAIL()</script>';
    const i = s.lastIndexOf('</body>'); s = i >= 0 ? s.slice(0, i) + tail + s.slice(i) : s + tail;
    res.setHeader('Cache-Control', 'no-cache'); res.type('html').send(s);
  });

  /* ---------- modül veri API'si ---------- */
  const guard = (req, res) => {
    const mod = req.params.mod; if (!MODS[mod]) { res.status(404).json({ code: 'not_found' }); return null; }
    const a = access(req.user, mod); if (!a) { res.status(403).json({ code: 'permission_denied' }); return null; }
    const rel = req.query.path == null ? '' : cleanPath(req.query.path);
    if (req.query.path != null && !rel) { res.status(400).json({ code: 'invalid_argument' }); return null; }
    return { mod, a, rel, full: rel ? `m/${mod}/${rel}` : '' };
  };
  async function sevkCtx(g) {
    if (g.mod !== 'sevk' || !g.a.regions) return null;
    const q = await pool.query('SELECT data FROM docs WHERE path=$1', ['m/sevk/turraporu/meta']);
    return { cust: q.rows.length ? (JSON.parse(q.rows[0].data).customers || {}) : {} };
  }
  app.get('/api/m/:mod/me', (req, res) => { const g = guard(req, res); if (!g) return; res.json({ u: g.a.u, edit: g.a.edit, regions: g.a.regions }); });
  app.get('/api/m/:mod/col', async (req, res) => {
    const g = guard(req, res); if (!g) return;
    try {
      const q = await pool.query('SELECT path, data FROM docs WHERE parent=$1', [g.full]);
      const ctx = await sevkCtx(g); const docs = [];
      q.rows.forEach(r => { const rel = r.path.slice(`m/${g.mod}/`.length); const d = filterDoc(g.mod, rel, JSON.parse(r.data), g.a.regions, ctx); if (d !== undefined) docs.push({ id: rel.split('/').pop(), data: d }); });
      res.setHeader('Cache-Control', 'no-store'); res.json({ docs });
    } catch (e) { console.error(e); res.status(500).json({ code: 'unavailable' }); }
  });
  app.get('/api/m/:mod/doc', async (req, res) => {
    const g = guard(req, res); if (!g) return;
    try {
      const q = await pool.query('SELECT data FROM docs WHERE path=$1', [g.full]);
      const d = q.rows.length ? filterDoc(g.mod, g.rel, JSON.parse(q.rows[0].data), g.a.regions, await sevkCtx(g)) : undefined;
      res.setHeader('Cache-Control', 'no-store'); res.json(d === undefined ? { exists: false } : { exists: true, data: d });
    } catch (e) { console.error(e); res.status(500).json({ code: 'unavailable' }); }
  });
  app.put('/api/m/:mod/doc', express.json({ limit: '30mb' }), async (req, res) => {
    const g = guard(req, res); if (!g) return;
    if (!g.rel || !req.body || typeof req.body !== 'object') return res.status(400).json({ code: 'invalid_argument' });
    if (!canWriteRel(g.mod, g.a, g.rel)) return res.status(403).json({ code: 'permission_denied' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      let data = req.body;
      if (req.query.merge === '1') {
        const q = await client.query('SELECT data FROM docs WHERE path=$1 FOR UPDATE', [g.full]);
        if (!q.rows.length && req.query.must === '1') { await client.query('ROLLBACK'); return res.status(404).json({ code: 'not_found' }); }
        data = deepMerge(q.rows.length ? JSON.parse(q.rows[0].data) : {}, req.body);
      }
      await client.query(`INSERT INTO docs(path,parent,data,updated_by) VALUES($1,$2,$3,$4)
        ON CONFLICT(path) DO UPDATE SET data=EXCLUDED.data, rev=nextval('docs_rev'), updated_by=EXCLUDED.updated_by, updated_at=now()`,
        [g.full, parentOf(g.full), JSON.stringify(data), g.a.u]);
      await client.query('COMMIT'); res.json({ ok: true });
    } catch (e) { await client.query('ROLLBACK').catch(() => { }); console.error(e); res.status(500).json({ code: 'unavailable' }); }
    finally { client.release(); }
  });
  app.delete('/api/m/:mod/doc', async (req, res) => {
    const g = guard(req, res); if (!g) return;
    if (!g.rel || !canWriteRel(g.mod, g.a, g.rel)) return res.status(403).json({ code: 'permission_denied' });
    try { await pool.query('DELETE FROM docs WHERE path=$1', [g.full]); res.json({ ok: true }); }
    catch (e) { console.error(e); res.status(500).json({ code: 'unavailable' }); }
  });

  /* ---------- ilk açılışta Claude'dan alınan verileri bir kez yükle ---------- */
  async function seed(mod) {
    const f = path.join(DIR, 'seed', mod + '.json'); if (!fs.existsSync(f)) return;
    const mark = `m/${mod}/_sistem/seed`;
    const has = await pool.query('SELECT 1 FROM docs WHERE path=$1', [mark]); if (has.rows.length) return;
    const docs = JSON.parse(fs.readFileSync(f, 'utf8'));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const [rel, data] of Object.entries(docs)) {
        const p = `m/${mod}/${cleanPath(rel)}`;
        await client.query(`INSERT INTO docs(path,parent,data,updated_by) VALUES($1,$2,$3,'seed') ON CONFLICT(path) DO NOTHING`, [p, parentOf(p), JSON.stringify(data)]);
      }
      await client.query(`INSERT INTO docs(path,parent,data,updated_by) VALUES($1,$2,$3,'seed')`, [mark, parentOf(mark), JSON.stringify({ at: new Date().toISOString(), n: Object.keys(docs).length })]);
      await client.query('COMMIT'); console.log(`modül ${mod}: ${Object.keys(docs).length} kayıt yüklendi`);
    } catch (e) { await client.query('ROLLBACK').catch(() => { }); console.error('modül seed', mod, e.message); }
    finally { client.release(); }
  }
  /* ---------- Claude sohbetinden gelen güncellemeler: moduller/guncelleme/*.json ----------
     Biçim: { "mod": "opos" | "hedef", "docs": { "bolge/B1": {...}, ... } }
     Her dosya bir kez işlenir (içerik özetiyle işaretlenir). Ortak notlara (shared/...) asla dokunmaz.
     OPOS "bolge/Bx": geçmiş (history) sunucuda, mevcut kayda eklenerek hesaplanır – Yönetim'deki Kaydet gibi. */
  const crypto = require('crypto');
  async function applyUpdates() {
    const dir = path.join(DIR, 'guncelleme'); if (!fs.existsSync(dir)) return;
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
    for (const f of files) {
      const raw = fs.readFileSync(path.join(dir, f), 'utf8');
      const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16);
      let u; try { u = JSON.parse(raw); } catch (e) { console.error('güncelleme okunamadı', f); continue; }
      if (!MODS[u.mod] || !u.docs || typeof u.docs !== 'object') { console.error('güncelleme biçimi hatalı', f); continue; }
      const mark = `m/${u.mod}/_sistem/imp/${hash}`;
      if ((await pool.query('SELECT 1 FROM docs WHERE path=$1', [mark])).rows.length) continue;
      const client = await pool.connect();
      try {
        await client.query('BEGIN'); let n = 0;
        for (const [rel0, data0] of Object.entries(u.docs)) {
          const rel = cleanPath(rel0); if (!rel || /^(shared|_sistem)(\/|$)/.test(rel) || !data0 || typeof data0 !== 'object') continue;
          const p = `m/${u.mod}/${rel}`; let data = data0;
          if (u.mod === 'opos' && /^bolge\/[^/]+$/.test(rel)) {
            const q = await client.query('SELECT data FROM docs WHERE path=$1 FOR UPDATE', [p]);
            const old = q.rows.length ? JSON.parse(q.rows[0].data) : {};
            const code = rel.split('/')[1];
            data = Object.assign({ code, name: 'Bölge ' + code.slice(1), stand: '', items: [], files: [], note: '', history: [] }, old, data0);
            data.files = data0.files || old.files || [];
            const items = (data.items || []).filter(i => String(i.dergah || '').trim() || +i.borc);
            data.items = items;
            if (!data0.history) {
              let h = (old.history || []).filter(x => x.stand !== data.stand);
              if (data.stand) h.push({ stand: data.stand, total: Math.round(items.reduce((s, i) => s + (+i.borc || 0), 0) * 100) / 100,
                items: Object.fromEntries(items.map(i => [String(i.kd), Math.round((+i.borc || 0) * 100) / 100])) });
              data.history = h.sort((a, b) => a.stand < b.stand ? -1 : 1).slice(-26);
            }
          }
          await client.query(`INSERT INTO docs(path,parent,data,updated_by) VALUES($1,$2,$3,'guncelleme')
            ON CONFLICT(path) DO UPDATE SET data=EXCLUDED.data, rev=nextval('docs_rev'), updated_by=EXCLUDED.updated_by, updated_at=now()`, [p, parentOf(p), JSON.stringify(data)]);
          n++;
        }
        await client.query(`INSERT INTO docs(path,parent,data,updated_by) VALUES($1,$2,$3,'guncelleme')`, [mark, parentOf(mark), JSON.stringify({ file: f, at: new Date().toISOString(), n })]);
        await client.query('COMMIT'); console.log(`güncelleme ${f}: ${n} kayıt`);
      } catch (e) { await client.query('ROLLBACK').catch(() => { }); console.error('güncelleme', f, e.message); }
      finally { client.release(); }
    }
  }
  let tries = 0;
  (function run() { Promise.all(Object.keys(MODS).map(seed)).then(applyUpdates).catch(e => { if (++tries < 10) setTimeout(run, 5000); else console.error('seed', e.message); }); })();
};
