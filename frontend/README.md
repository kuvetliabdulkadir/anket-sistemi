# Özbağ Anket Sistemi — Arayüz (tanıtım sürümü)

Tasarım belgesi: `../docs/Anket Sistemi — Frontend Tasarımı.md` (sürüm 1.0).
Bu sürüm backend olmadan, tarayıcıdaki sahte API ve hayali verilerle çalışır.

## Klasörler

| Klasör | Ne var |
| --- | --- |
| `apps/panel` | Yönetim paneli + Bekleyen Anketlerim (portala gömülecek) |
| `apps/fill` | Anket doldurma uygulaması (anket.ozbag.com) |
| `packages/ui` | Renkler, yazı tipi, ortak bileşenler |

## Çalıştırma

```powershell
npm install          # bir kez: tüm paketleri kurar
npm run dev:panel    # panel   → http://localhost:5173
npm run dev:fill     # doldurma → http://localhost:5174
```
