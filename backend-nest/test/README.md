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
- `auth/` — `core/` (giriş, parola, izinler, denetim), `totp/` (2FA kurulumu, giriş, kaldırma, sıfırlama); step-up, parola tokenı, köken denetimi, kiracı izolasyonu
- `org/` — `units/`, `people/`, `person-roles/`, `groups/`, `imports/` (kişi Excel aktarımı), `managers/`
- `surveys/` — `draft/` (oluşturma, yayınlama, Anketlerim); kategoriler, şablonlar, kütüphane
- `dispatch/` — `wizard/` (sihirbaz), `fill/` (doldurma ekranı), `waves/` (gönderimler); hedef kitle, takipler, zamanlayıcı
- `automations/` — `rules/` (otomatik gönderim kuralları ve olaylar), `actions/` (aksiyonlar, otomatik aksiyon, tetikleyici tekrarları), `integrations/` (kaynaklar, dış olaylar, API anahtarı)
- `messaging/` — `sms/`, `whatsapp/` (`queue/` dahil); e-posta, şablonlar, teslimat raporu, abonelik iptali
- `reports/` — `breakdown/` (kırılımlar), `release/` (serbest bırakma); erişim, liste, yorumlar, dışa aktarma, pano
- `portal/` — Portal ayarları, sandbox kapatma, kuyruk, yoklama, kalıcı yoklama hatası, webhook
- `settings/` — Genel kurum ayarları, marka/logo, saklama, denetim logları

## Yazım kuralları
- Dosya adı konuyu söyler: `<modül>/<konu>.e2e-spec.ts` (kebab-case); büyük konu kendi alt klasörüne ayrılır.
- Alt klasördeki dosyaların ortak kurulumu `ortam.ts` içindedir. Her dosya en üstte `ortamiKur('<anahtar>')` çağırır; anahtar kiracı slug'ına, e-postalara ve ltree kök yoluna eklenir, böylece paralel koşan dosyalar birbirinin verisine dokunmaz.
- describe/it başlıkları davranışı ve beklenen sonucu söyler; faz, adım ya da tarih etiketi yazılmaz.

`test/e2e/automations/actions/tracking.e2e-spec.ts`, cihaz kilidini ve ayrı hız sınırını, posta hatasından hemen sonra yeni OTP alınmasını, eşzamanlı isteklerde tek posta gönderimini ve bir OTP'nin yalnızca bir kez tüketilmesini sınar. PostgreSQL gerçektir. Posta sürücüsü test sahtesidir.
