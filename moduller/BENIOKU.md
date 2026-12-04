# Ahmet modülleri – OPOS + Bölge Hedef

Osman, bu klasör portala iki sayfa ekler:

- **/m/opos** – Bölge Açık Bakiye (OPOS) Konsolu
- **/m/hedef** – Bölge Hedef Raporu

## server.js'de tek satır

`const canWrite = ...` satırının hemen altında:

```js
require('./moduller/moduller')(app, { pool, express, cleanPath, uKey, findFile });
```

server.js'i yeniden ürettirirsen **bu satırı koru**, yoksa iki sayfa kaybolur.
index.html'e dokunulmadı. Menü düğmeleri (sağ alt köşe) sunucu tarafından eklenir.

## Veriler

- Aynı PostgreSQL `docs` tablosunda, `m/opos/...` ve `m/hedef/...` yolunda durur.
- `/api/col`, `/api/doc`, `/api/batch` bu yollara erişemez (Bölge kısıtı aşılmasın diye).
- İlk açılışta `seed/` klasöründeki Claude verileri **bir kez** yüklenir (`m/<modül>/_sistem/seed` işareti).

## Kim neyi görür? → `erisim.json`

| Liste | Anlamı |
|---|---|
| `duzenle` | veri girer (OPOS Yönetim, Hedef yüklemeleri) |
| `tam` | tüm Bölgeleri görür, not yazar |
| `bolge` | kullanıcı → sadece kendi Bölgesi (b1 → B1 …), sadece kendi Bölgesine not |
| `digerleri` | `"yok"` = diğer kullanıcılar hiçbir şey görmez (`"hepsi"` = hepsi okur) |

Kullanıcılar (b1…b7, serdar, senol) NakisPanel → Kullanıcılar'da açılmalı.

## Claude sohbetinden güncelleme

Ahmet verileri Claude'a verir → Claude `moduller/guncelleme/` içine bir JSON dosyası yazar → GONDER.
Sunucu açılışta her dosyayı **bir kez** işler. Ortak notlara dokunmaz; OPOS geçmişi otomatik eklenir.

## Sevkiyat Planı (/m/sevk)

Mustafa'nın TURRAPORU sayfası (izniyle). Veriler `m/sevk/turraporu/...`.
Düzenleyenler: `erisim.json` → `moduller.sevk.duzenle` (admin, mustafa). Diğerleri Bölge görünümünde (#bolge) sadece okur; b1…b7 sadece kendi Bölgesinin satırlarını görür.
