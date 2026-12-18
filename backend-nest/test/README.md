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
- `auth/` — `core/` (giriş, parola, izinler, denetim), `totp/` (2FA), `password-token/` (davet ve parola kurma), `tenant-isolation/`; step-up, köken denetimi, süper yönetici 2FA
- `org/` — `units/` (`excel-import/` dahil), `people/` (`bulk-lock-order/`, `role-race/` eşzamanlılık testleri dahil), `person-roles/`, `groups/`, `imports/` (kişi Excel aktarımı), `managers/`
- `surveys/` — `draft/` (oluşturma, yayınlama, Anketlerim), `templates/`, `categories/`, `library/`
- `dispatch/` — `wizard/` (sihirbaz), `fill/` (doldurma ekranı), `waves/` (gönderimler), `audience/` (hedef kitle), `follow-ups/` (takip listesi); zamanlayıcı, başarısız işler, tekrar bildirimi
- `automations/` — `rules/` (otomatik gönderim kuralları, olaylar, `scope/`, `tenant-isolation/`), `actions/` (`tracking/` aksiyon takibi ve paylaşım OTP'si, `auto-actions/`, tetikleyici tekrarları), `integrations/` (`sources/`, dış olaylar, API anahtarı)
- `messaging/` — `sms/`, `whatsapp/` (`queue/`, `settings/`, `webhook/`), `email/`, `templates/`, `builtin-messages/`; kanal hesapları, teslimat raporu, SMS kuyruğu, abonelik iptali
- `reports/` — `overview/` (liste ve detay), `access/`, `dashboard/`, `questions/`, `respondents/`, `comments/`, `exports/`, `breakdown/` (kırılımlar), `release/` (serbest bırakma)
- `portal/` — Portal ayarları, sandbox kapatma, kuyruk, yoklama, kalıcı yoklama hatası, webhook
- `settings/` — `general/` (genel ayarlar, logo), `retention/` (saklama), `audit/` (işlem günlüğü)

## Yazım kuralları
- Dosya adı konuyu söyler: `<modül>/<konu>.e2e-spec.ts` (kebab-case); büyük konu kendi alt klasörüne ayrılır.
- Bir test dosyası 400 satırı geçmez; geçerse alt konulara bölünür. Tek testlik küçük dosya açılmaz, konusu en yakın dosyaya eklenir.
- Alt klasördeki dosyaların ortak kurulumu `ortam.ts` içindedir. Her dosya en üstte `ortamiKur('<anahtar>')` çağırır; anahtar kiracı slug'ına, e-postalara ve ltree kök yoluna eklenir, böylece paralel koşan dosyalar birbirinin verisine dokunmaz.
- describe/it başlıkları davranışı ve beklenen sonucu söyler; faz, adım ya da tarih etiketi yazılmaz.

`test/e2e/automations/actions/tracking/share-otp.e2e-spec.ts`, cihaz kilidini ve ayrı hız sınırını, posta hatasından hemen sonra yeni OTP alınmasını, eşzamanlı isteklerde tek posta gönderimini ve bir OTP'nin yalnızca bir kez tüketilmesini sınar. PostgreSQL gerçektir. Posta sürücüsü test sahtesidir.
