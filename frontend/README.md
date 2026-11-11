# Özbağ Anket Sistemi — Arayüz

Tasarım belgesi: `../docs/Anket Sistemi — Frontend Tasarımı.md` (sürüm 1.0).
Tanıtım sürümünün açılışı ve gezintisi: `../docs/Tanıtım Sürümü — Açma ve Gezinti.md`.

## Klasörler

| Klasör | Ne var |
| --- | --- |
| `apps/panel` | Yönetim paneli + Bekleyen Anketlerim |
| `apps/fill` | Anket doldurma uygulaması (anket.ozbag.com) |
| `packages/api` | Uçların sözleşmesi (türler + çağrılar) ve sahte API (MSW) |
| `packages/i18n` | Ekran metinleri |
| `packages/ui` | Renkler, yazı tipi, ortak bileşenler |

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
| `VITE_LIVE_GROUPS=me,units` | mock modunda yalnız bu uç grupları gerçek backend'e bırakılır. |
| `VITE_API_PROXY` | Backend adresi (varsayılan `http://localhost:3000`). |

Giriş, 2FA ve parola uçları (`/api/auth/*`) hiç sahtelenmez; her zaman backend'e gider.
Tanıtım sürümünü derlemek için `VITE_API_MODE=mock` açıkça yazılır.

## Denetimler

```powershell
npm run typecheck    # tür kontrolü (iki uygulama)
npm run build        # derleme
```
