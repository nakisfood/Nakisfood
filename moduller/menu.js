/* NakisPanel · OPOS ve Hedef girişleri (sadece erişimi olan kullanıcılara)
   - Kullanıcı ana sayfasında: «Şikayet Formu» kutusunun üstünde iki kutu (aynı görünüm)
   - Bu kutular ekranda yoksa (ör. admin paneli): sağ altta iki düğme */
(function () {
  'use strict';
  if (window.__npModMenu) return; window.__npModMenu = true;
  const de = () => { try { return (localStorage.getItem('nakis_dil_v1') || document.documentElement.lang) === 'de'; } catch (e) { return false; } };
  const ITEMS = [
    { k: 'opos', href: '/m/opos', ic: '📊', col: '#d9232b', tr: ['Açık Bakiye (OPOS)', 'Bölgelere göre açık bakiyeler ve geç ödemeler'], de: ['Offene Posten (OPOS)', 'Offene Salden je Bölge und Spätzahler'] },
    { k: 'hedef', href: '/m/hedef', ic: '🎯', col: '#2b5d96', tr: ['Bölge Hedef', 'Hedef, sipariş ve gerçekleşen – Bölge ve hafta bazında'], de: ['Bölge-Ziele', 'Ziel, Bestellung und Ist – je Bölge und Woche'] },
    { k: 'sevk', href: '/m/sevk', ic: '🚚', col: '#11815a', tr: ['Sevkiyat Planı', 'Müşteri listesi ve ürün siparişleri'], de: ['Lieferplan', 'Kundenliste und Produktbestellungen'] },
  ];

  const go = it => { if (it.ext) window.open(it.href, '_blank', 'noopener'); else location.href = it.href; };
  function tileFrom(ref, it) {
    const L = de() ? it.de : it.tr;
    const b = ref.cloneNode(true);                       // Osman'ın kutusunun aynısı
    b.removeAttribute('data-sp'); b.setAttribute('data-npmod', it.k);
    b.style.borderLeftColor = it.col; b.style.width = '100%'; b.style.boxSizing = 'border-box';
    const cs = getComputedStyle(ref); b.style.padding = cs.padding; b.style.gap = cs.gap;
    const spans = b.children;
    if (spans[0]) { spans[0].textContent = it.ic; spans[0].style.fontSize = getComputedStyle(ref.children[0]).fontSize; }
    const t = b.querySelector('b'), rb = ref.querySelector('b');
    if (t) { t.textContent = L[0]; if (rb) t.style.fontSize = getComputedStyle(rb).fontSize; }
    const sub = t && t.nextElementSibling, rs = rb && rb.nextElementSibling;
    if (sub) { sub.textContent = L[1]; if (rs) sub.style.fontSize = getComputedStyle(rs).fontSize; }
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); go(it); });
    return b;
  }
  function placeTiles() {
    const tb = document.getElementById('toolBody'); if (!tb) return false;
    const sik = tb.querySelector('button[data-sp="sik"]') || tb.querySelector('button[data-sp="oneri"]');
    const any = sik || tb.querySelector('button[data-sp="afis"]');
    if (!any) return false;
    if (tb.querySelector('[data-npmod]')) return true;
    const anchor = (any.parentNode && any.parentNode.classList.contains('spw')) ? any.parentNode : any;
    ITEMS.forEach(it => {
      const t = tileFrom(any, it);
      if (sik) anchor.before(t); else anchor.after(t);
    });
    return true;
  }

  /* admin paneli: sol yan menüde (#sNav) kendi grubu «Bölge» */
  const SVG = '<svg viewBox="0 0 24 24"><path d="M3 13h2v8H3zm4-6h2v14H7zm4 3h2v11h-2zm4-7h2v18h-2zm4 9h2v9h-2z"/></svg>';
  function placeSide() {
    const w = document.querySelector('#sNav .sn-wrap'); if (!w) return false;
    if (w.querySelector('[data-npmod]')) return true;
    /* önce «Müşteriler» grubunun içine */
    const mus = w.querySelector('.sn-g[data-g="mus"] .sn-b');
    if (mus) {
      const col = (mus.querySelector('.sn-i') && mus.querySelector('.sn-i').style.getPropertyValue('--c')) || '#e83e8c';
      ITEMS.forEach(it => {
        const i = document.createElement('button'); i.className = 'sn-i'; i.style.setProperty('--c', col); i.setAttribute('data-npmod', it.k);
        i.textContent = (de() ? it.de : it.tr)[0];
        i.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); go(it); });
        mus.appendChild(i);
      });
      return true;
    }
    /* Müşteriler grubu yoksa: kendi grubu «Bölge» */
    const g = document.createElement('div');
    let open = true; try { open = localStorage.getItem('np_mod_side') !== '0'; } catch (e) { }
    g.className = 'sn-g' + (open ? ' open' : ''); g.setAttribute('data-npg', '1');
    const h = document.createElement('button'); h.className = 'sn-h'; h.style.setProperty('--c', '#d9232b');
    h.innerHTML = '<span class="dot"></span><span class="sn-ic">' + SVG + '</span>Bölge<span class="chev">▶</span>';
    h.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); g.classList.toggle('open'); try { localStorage.setItem('np_mod_side', g.classList.contains('open') ? '1' : '0'); } catch (x) { } });
    const b = document.createElement('div'); b.className = 'sn-b';
    ITEMS.forEach(it => {
      const i = document.createElement('button'); i.className = 'sn-i'; i.style.setProperty('--c', it.col); i.setAttribute('data-npmod', it.k);
      i.textContent = it.ic + ' ' + (de() ? it.de : it.tr)[0];
      i.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); go(it); });
      b.appendChild(i);
    });
    g.appendChild(h); g.appendChild(b); w.appendChild(g);
    return true;
  }

  function floatBox() {
    const box = document.createElement('div'); box.id = 'npModMenu';
    box.style.cssText = 'position:fixed;right:max(14px,env(safe-area-inset-right,0px));bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:2147482000;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;font:700 13px system-ui,sans-serif';
    ITEMS.forEach(it => {
      const a = document.createElement('a'); a.href = it.href; if (it.ext) { a.target = '_blank'; a.rel = 'noopener'; } a.textContent = it.ic + ' ' + (de() ? it.de : it.tr)[0];
      a.style.cssText = `background:${it.k === 'opos' ? 'linear-gradient(135deg,#e32a31,#b5121a)' : 'linear-gradient(135deg,#3b6fae,#1f3f66)'};color:#fff;padding:9px 15px;border-radius:999px;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,.25)`;
      box.appendChild(a);
    });
    document.body.appendChild(box); return box;
  }

  const allowed = new Set();
  Promise.all(ITEMS.filter(it => !it.ext).map(it => fetch('/api/m/' + it.k + '/me', { credentials: 'same-origin', cache: 'no-store' })
    .then(r => { if (r.ok) allowed.add(it.k); }).catch(() => { })))
    .then(() => {
      for (let i = ITEMS.length - 1; i >= 0; i--) if (!ITEMS[i].ext && !allowed.has(ITEMS[i].k)) ITEMS.splice(i, 1);
      if (!ITEMS.length) return;
      const box = floatBox();
      let t = null;
      const tick = () => { t = null; const a = placeTiles(), b = placeSide(); box.style.display = (a || b) ? 'none' : 'flex'; };
      new MutationObserver(() => { if (!t) t = setTimeout(tick, 150); }).observe(document.body, { childList: true, subtree: true });
      tick();
    })
    .catch(() => { });
})();
