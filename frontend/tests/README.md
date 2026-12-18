# Frontend Test Yapısı

| Klasör | Test Türü | Ne Sınar? | Komut |
|---|---|---|---|
| `apps/**/*.spec.ts`, `packages/**/*.spec.ts` | Birim (Unit · Vitest) | Koşullu dallanma, 17 soru tipi doğrulama (`photo` dahil; fotoğraf/belge ayrı sınır), CSV okuyucu, belge görüntüleyici okuyucuları (ZIP, Excel sayı/tarih biçimleri, CSV), mesaj değişkenleri, işlem günlüğü biçimlendirme, göreli tarihler ve aksiyon paylaşımı hata mesajları | `npm run test:unit` |
| `tests/mock/fill/` | Tarayıcı E2E (Sahte API) | Anket doldurma uygulaması, dallanma, SMS devralma, mobil | `npm run test:e2e:fill` |
| `tests/mock/panel/` | Tarayıcı E2E (Sahte API) | Panel ekranları, RBAC, anket/gönderim/rapor/kişi/ayar akışları | `npm run test:e2e:panel` |
| `tests/mock/regression/` | CSS / Arayüz / Erişilebilirlik | Doğrudan açılan ekranlarda düzen, menü yerleşimi ve WCAG (`@axe-core/playwright`) | `npm run test:e2e:regression` |
| `tests/live/` | Tam Yığın Canlı E2E | Gerçek backend + `anket_test` veritabanı ile uçtan uca akış | `npm run test:e2e:live` |
| `tests/helpers/` | Yardımcılar | `mock-helpers.ts` (MSW oturum/hata izleyici) ve `live-ortam.ts` | — |

Tüm sahte API (CI) testleri: `npm run test:e2e`
