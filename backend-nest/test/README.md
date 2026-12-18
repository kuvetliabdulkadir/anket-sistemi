# Backend Test Yapısı

| Klasör | Test Türü | Ne Sınar? | Komut |
|---|---|---|---|
| `src/**/*.spec.ts` | Birim (Unit) | Saf iş kuralları, guard/helper fonksiyonları (DB yok) | `npm run test:unit` |
| `test/contract/*.spec.ts` | Sözleşme & Parite | Hata kodları, i18n, SMS ve doğrulama paritesi | `npm run test:contract` |
| `test/contract/contract.e2e-spec.ts` | HTTP ve OpenAPI sözleşmesi | Gerçek API yanıtlarının frontend tipleriyle uyumu ve aksiyon paylaşım uçlarının Swagger kaydı | `npm run test:e2e -- test/contract/contract.e2e-spec.ts` |
| `test/db-schema/` | Veritabanı Şeması | PostgreSQL kısıt, tetikleyici, indeks ve kilit kuralları | `npm run test:schema` |
| `test/e2e/<modül>/` | API E2E | Gerçek NestJS + PostgreSQL (`anket_test`, `NOBYPASSRLS` `anket_api_test` RLS rolü) HTTP akışları | `npm run test:e2e` |
| `test/perf/` | Performans (İsteğe bağlı) | Yüksek veri ve eşzamanlı istek ölçümü (`PERF_TESTS=1`) | `PERF_TESTS=1 npm run test:e2e -- test/perf/` |
| `test/helpers/` | Yardımcılar | `E2eUygulama` (ortak Nest/DB yaşam döngüsü), `e2e.ts`, `db-guard.ts` | — |

## `test/e2e/` Modül Dağılımı
- `auth/` — Oturum, 2FA/TOTP, step-up, parola tokenı, köken denetimi, kiracı izolasyonu
- `org/` — Birimler, kişiler, kişi rolleri, gruplar, Excel içe aktarma, yöneticiler
- `surveys/` — Anket taslakları, kategoriler, şablonlar, kütüphane
- `dispatch/` — Hedef kitle, gönderim dalgaları, sihirbaz, doldurma, takipler, zamanlayıcı
- `automations/` — Otomatik gönderim, otomatik aksiyon, aksiyonlar, tetikleyici tekrarları, dış olaylar, entegrasyonlar
- `messaging/` — SMS, WhatsApp, e-posta, şablonlar, teslimat raporu, abonelik iptali
- `reports/` — Raporlar, kırılımlar, yorumlar, dışa aktarma, serbest bırakma, pano
- `portal/` — Portal ayarları, sandbox kapatma, kuyruk, yoklama, kalıcı yoklama hatası, webhook
- `settings/` — Genel kurum ayarları, marka/logo, saklama, denetim logları

`test/e2e/automations/actions.e2e-spec.ts`, cihaz kilidini ve ayrı hız sınırını, posta hatasından hemen sonra yeni OTP alınmasını, eşzamanlı isteklerde tek posta gönderimini ve bir OTP'nin yalnızca bir kez tüketilmesini sınar. PostgreSQL gerçektir. Posta sürücüsü test sahtesidir.
