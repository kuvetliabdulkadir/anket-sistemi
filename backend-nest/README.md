# Özbağ Anket Sistemi — Backend (NestJS)

NestJS modüler monolit + PostgreSQL. Mimari özeti: `../docs/Teslim Belgesi/02-Mimari-ve-Klasor-Yapisi.md`.
Uçların sözleşmesi frontend tarafında durur: `../frontend/packages/api/src/`.

## Gerçek uçlar

Tüm ana modüller gerçek PostgreSQL veritabanı üzerinde (83 kurum tablosunda PostgreSQL RLS etkin) çalışır (`src/modules/` altında 27 klasör,
`src/db/sql/` altında 93 göç dosyası `001` → `093`):

| Alan | Ne var |
| --- | --- |
| Giriş / oturum / 2FA | `/api/auth/login`, `logout`, parola değiştirme/sıfırlama/davet, TOTP kurulum/onay/kurtarma, hassas işlemlerde step-up, `/api/me` |
| Rehber ve kurum | Birimler (`/api/units`, ağaç, taşıma, Excel aktarımı), Kişiler (`/api/people`, şifreli telefon/e-posta, gerekçeli telefon açma, kanal engeli kaldırma `/api/people/:id/unblock`), Roller (`/api/person-roles`), Gruplar (`/api/groups`, sabit + kurallı), Excel içe aktarma (`/api/imports`) |
| Yöneticiler ve ayarlar | Yönetici ve yetki paketleri (`/api/managers`, 26 izin / 8 hassas), genel/marka/logo/saklama/kanal ayarları, mesaj şablonları, yerleşik mesaj metinleri ve mesaj değişkenleri (`/api/settings/*`) |
| Anket oluşturucu | Anketler, taslak/yayın/sürüm kilidi, şablonlar, soru bankası, kategoriler, rapor etiketleri, anket bazında rapor erişimi (Standart/Özel + raporu görebilecekler listesi, `/api/surveys/:id/report-access`) (`/api/surveys/*`, `/api/templates/*`, `/api/library/*`) |
| Gönderim ve doldurma | Çok kanallı gönderim sihirbazı (SMS/WhatsApp/E-posta), tekrarlayan dönemler, otomatik gönderim kuralları (işlem keşfi/arşivi, kural duraklatma sebebi), girişsiz doldurma ve WebP fotoğraf + PDF/DOCX/XLSX/CSV belge yükleme (`/api/f/*`, cihaz kilidi, SMS koduyla devralma) |
| Mesajlaşma ve webhook | İleti Merkezi SMS, Meta WhatsApp Cloud API, SMTP e-posta + abonelikten çık (`/api/abonelik/*`), Meta WhatsApp webhook'u (`/api/webhook/whatsapp`) |
| Raporlar, pano, aksiyonlar | Raporlar (anonim eşik, adımlı görünürlük, maskeli/ham yorumlar, dışa aktarma, takip listesi), Genel Bakış panosu, aksiyon takibi ve girişsiz cihaz-kilitli/OTP paylaşım uçları (`/api/public/actions/*`), bildirimler, değiştirilemez denetim kaydı |
| Otomatik aksiyon ve dış sistemler | Düşük cevapta kendiliğinden aksiyon (kural + yönlendirme ya da kuralsız otomatik mod, tek cevap ve toplu rapor tetikleyicisi), kurum portalında talep açma (`/api/webhook/portal/:id`, kalıcı hata eşikli yoklama), dış sistem API'si (`/api/external/events`, `/api/external/units`, `/api/external/actions`, olay kaynağı imza/hatalı istek listesi `/api/settings/event-source*`) |

Ayrıntılı dosya dosya rehber: `../docs/Teslim Belgesi/09-Backend-Kod-Rehberi.md`.

## Kurulum

Node sürümü `.nvmrc` ile sabit (24.23.0).

```powershell
npm install
cp .env.example .env        # değerleri düzenle (veritabanı, APP_ENCRYPTION_KEY, PANEL_URL)
npm run db:migrate          # şemayı kurar (src/db/sql/ altındaki numaralı dosyalar)
npm run seed:permissions    # izin kataloğu
npm run seed:admin -- "ad@ornek.com" "Parola1234" "Ad Soyad"
npm run seed:packages       # hazır yetki paketleri (İK, Birim yöneticisi, Rapor izleyici)
npm run start:dev           # http://localhost:3000/api
```

Uygulanmış bir SQL dosyası sonradan DEĞİŞTİRİLMEZ; değişiklik yeni numaralı dosyayla yapılır.

`DB_POOL_WARMUP` varsayılan olarak `0` değerindedir. Pozitif bir değer verilirse uygulama, HTTP
isteklerini kabul etmeden önce bu sayıda PostgreSQL bağlantısı açar ve boşta kalan havuzu bu
sayının altına düşürmez. Değer `DB_POOL_MAX` sınırını aşamaz. Her uygulama örneği kendi havuzunu
kullanır. Isıtma sırasında bağlantı kurulamazsa uygulama açılışı başarısız olur.

Portal ve Kişi Kaynağı için sırasıyla `PORTAL_ALLOWED_TARGETS` ve `PEOPLE_SOURCE_ALLOWED_TARGETS`
ayarlanır. Değerler virgülle ayrılmış tam HTTP(S) kökenleridir (protokol, sunucu ve port).
Alan adını onaylanan IP ile eşleyin (`https://portal.kurum.test=10.20.0.10`). Doğrudan IP
kullanılıyorsa yalnız köken yeterlidir (`http://10.20.0.11:8080`). Uygulama belirtilen IP'ye
bağlanır ve HTTPS sertifikasını URL'deki alan adına göre doğrular. DNS ya da IP planı değişirse
izin listesini de güncelleyin. HTTP entegrasyonları etkin bir kurulumda dağıtımdan önce mevcut
hedeflerin izin listesine eklenmesi gerekir. Boş liste HTTP isteklerini engeller.

## Komutlar

| Komut | Ne yapar |
| --- | --- |
| `npm run start:dev` | Geliştirme sunucusu (dosya değişince yeniden başlar) |
| `npm run build` / `npm run start:prod` | Derleme / derlenmiş sürümü çalıştırma |
| `npm run typecheck`, `npm run lint` | Tür kontrolü, lint |
| `npm test` | Birim ve sözleşme testleri (`test:unit`, `test:contract`, `test:schema` ayrı da çalıştırılabilir) |
| `npm run test:e2e` | Uçtan uca testler (gerçek veritabanına, yalnız `e2e-*` kiracılarına yazar) |
| `npm run db:migrate` | Bekleyen SQL dosyalarını uygular |
| `npm run seed:packages` | Hazır yetki paketlerini her kiracıya yazar (tekrar çalıştırılabilir) |
| `npm run seed:content` | JSON dosyasından (`icerik/hazir-icerik.json`) hazır şablon ve soru bankası yükler (varsayılan deneme, `-- --apply` ile yazar) |
| `npm run seed:units`, `npm run seed:demo-users` | Örnek birimler ve deneme kullanıcıları |
| `npm run invite:user` | Kullanıcıya parola belirleme bağlantısı üretir |
| `npm run db:cleanup-sessions` | Süresi geçmiş oturumları siler |
| `npm run audit:verify` | Denetim kaydı zincirini doğrular (yalnız okur) |
| `npm run db:types` | Veritabanından tür dosyasını yeniden üretir |
| `npm run docs:api` | Swagger/OpenAPI uç ve açıklama kapsamını ölçer (292 uç) |

Proje haritası, Swagger dışında kalan beş harici API ve üç webhook ucu dahil 300 HTTP ucu listeler.

## Canlıya alırken

- `NODE_ENV=production` yazılmalı. Yazılmazsa oturum çerezi http üzerinden de gider ve 2FA
  kapatılabilir (sunucu açılışta uyarır). `LOG_RESET_LINKS`, `LOG_SMS`, `TOTP_ENFORCE`,
  `MAIL_ALLOWLIST`, `SMS_ALLOWLIST`, `SWAGGER_UI` canlıda yazılmaz.
- `PANEL_URL`, `FILL_URL` (`https://<alan-adı>/f`) ve `CORS_ORIGINS` canlı adresi göstermeli:
  çerezli isteğe yalnız `PANEL_URL` kökeni izinlidir; CSRF köken denetimi bu üç adrese bakar.
- **`TRUST_PROXY` canlıda zorunludur** (boş bırakılırsa sunucu açılmaz): Nginx arkasında
  `TRUST_PROXY=true` (iki vekil varsa `2`), doğrudan erişilen vekilsiz sunucuda `TRUST_PROXY=false`.
- `HOST` varsayılan olarak `127.0.0.1`'dir (Nginx aynı makinede); Nginx başka makinedeyse iç IP
  veya `0.0.0.0` yazılır.
- Veritabanına süper kullanıcıyla (`postgres`) değil, yalnız bu veritabanına yetkili ayrı bir
  kullanıcıyla bağlanılmalı. Göçlerden sonra bir kez `npm run db:backfill-email-bidx` çalıştırılır.
- Giriş hız sınırı ve zamanlayıcı durumu süreç belleğinde tutulur; canlıda **yalnız bir API
  süreci** çalıştırılmalıdır (bkz. `../docs/Teslim Belgesi/08-BT-Kurulum-ve-Link-Guvenligi.md`).
- İçerik güvenlik politikası (CSP) ve HTTPS başlıkları Nginx'te tanımlanır (`../deploy/nginx/anket.conf.example`).
