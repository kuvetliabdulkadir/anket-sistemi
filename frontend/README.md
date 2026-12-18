# Özbağ Anket Sistemi — Arayüz

İki bağımsız React 19 + TypeScript + Vite uygulaması ve dört ortak paket (`npm workspaces`).
Güncel kurulum ve teslim belgeleri: `../docs/Teslim Belgesi/`.

## Klasörler

| Klasör | Ne var |
| --- | --- |
| `apps/panel` | Yönetim paneli (`/`) |
| `apps/fill` | Anket doldurma uygulaması (`/f/`) |
| `packages/api` | Uçların sözleşmesi (türler + çağrılar) ve geliştirme/tanıtım için sahte API (MSW) |
| `packages/survey-renderer` | 17 soru tipi (`photo` dahil: fotoğraf ve PDF/Word/Excel/CSV belge, ayrı sınırlar), doldurma bileşenleri, doğrulama ve koşullu mantık (doldurma + önizleme ortak kullanır); `src/viewer`: belge görüntüleyici (Word: docx-preview, Excel/CSV: kendi okuyucusu, Türkçe tarih/para biçimleri) |
| `packages/i18n` | Ekran metinleri ve hata kodu çevirileri (`i18next`) |
| `packages/ui` | Renk token'ları, yazı tipi, marka bileşenleri, ortak arayüz bileşenleri |

## Çalıştırma

```powershell
npm install          # bir kez: tüm paketleri kurar
npm run dev:panel    # panel   → http://localhost:5173
npm run dev:fill     # doldurma → http://localhost:5174
```

## Sahte API mi, gerçek backend mi

Ayarlar her uygulamanın `.env.local` dosyasında durur (örnek: `apps/panel/.env.example`).

| Ayar | Anlamı |
| --- | --- |
| `VITE_API_MODE=mock` | Uçlara tarayıcıdaki sahte API cevap verir. `npm run dev` için varsayılan. |
| `VITE_API_MODE=live` | Her istek gerçek backend'e gider. Derlenmiş sürümde (`npm run build`) varsayılan. |
| `VITE_LIVE_GROUPS=...` | mock modunda yalnız bu uç grupları gerçek backend'e bırakılır. |
| `VITE_API_PROXY` | Backend adresi (varsayılan `http://localhost:3000`). |

Giriş, 2FA ve parola uçları (`/api/auth/*`) hiç sahtelenmez; her zaman backend'e gider.
Tanıtım sürümünü derlemek için `VITE_API_MODE=mock` açıkça yazılır.

## Canlı derleme

Canlı (`VITE_API_MODE=live`) derlemede `apps/panel/.env.production.local` içinde `VITE_FILL_URL`
(`https://<alan-adı>/f`) ve `apps/fill/.env.production.local` içinde `VITE_PANEL_ORIGIN`
(`https://<alan-adı>`) tanımlı olmalıdır. Adres boşsa ya da `localhost` içeriyorsa derleme bilerek
durur (yerel deneme derlemesi için: `VITE_YEREL_DERLEME=1`).

## Denetimler

```powershell
npm run typecheck    # tür kontrolü (tüm workspace'ler)
npm run build        # derleme (apps/panel/dist + apps/fill/dist)
npm run test:unit    # Vitest, 9 dosyada 53 birim testi
npm run test:e2e     # Playwright, sahte API ile (backend gerekmez)
npm run test:e2e:live  # Playwright, gerçek backend + test veritabanı
```

Playwright testleri yerelde kurulu **Google Chrome**'u kullanır (`channel: 'chrome'`); Chrome yoksa
`npx playwright install chrome`. CI'da (`CI=1`) Playwright'ın Chromium'u kullanılır:
`npx playwright install --with-deps chromium`.

`test:e2e:live` için önce `backend-nest/.env` ve `.env.test` hazır olmalı, test veritabanı
`npm run db:test:prepare` ile kurulmuş olmalı. Backend 3100, panel 5185, doldurma 5186 portunda açılır;
gerçek SMS/e-posta gönderilmez.
