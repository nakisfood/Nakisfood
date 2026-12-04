/* NakisPanel · OPOS ve Hedef düğmeleri (sadece erişimi olan kullanıcılara) */
(function () {
  'use strict';
  if (window.__npModMenu) return; window.__npModMenu = true;
  fetch('/api/m/opos/me', { credentials: 'same-origin', cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(me => {
      if (!me) return;
      const de = (() => { try { return (localStorage.getItem('nakis_dil_v1') || document.documentElement.lang) === 'de'; } catch (e) { return false; } })();
      const box = document.createElement('div');
      box.id = 'npModMenu';
      box.style.cssText = 'position:fixed;right:max(14px,env(safe-area-inset-right,0px));bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:2147482000;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;font:700 13px system-ui,sans-serif';
      const btn = (href, txt, bg) => { const a = document.createElement('a'); a.href = href; a.textContent = txt;
        a.style.cssText = `background:${bg};color:#fff;padding:9px 15px;border-radius:999px;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,.25)`; return a; };
      box.appendChild(btn('/m/opos', de ? '📊 Offene Posten' : '📊 Açık Bakiye (OPOS)', 'linear-gradient(135deg,#e32a31,#b5121a)'));
      box.appendChild(btn('/m/hedef', de ? '🎯 Bölge-Ziele' : '🎯 Bölge Hedef', 'linear-gradient(135deg,#3b6fae,#1f3f66)'));
      document.body.appendChild(box);
    })
    .catch(() => { });
})();
