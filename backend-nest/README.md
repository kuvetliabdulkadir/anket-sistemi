# Özbağ Anket Sistemi — Backend (NestJS)

NestJS modüler monolit + PostgreSQL. Kod haritası: `../docs/Anket Sistemi — Kod Haritası.md`.
Uçların sözleşmesi frontend tarafında durur: `../frontend/packages/api/src/`.

## Şu an gerçek olan uçlar

| Alan | Ne var |
| --- | --- |
| Giriş / oturum | `/api/auth/login`, `logout`, parola değiştirme, `/api/me` |
| 2FA (TOTP) | kurulum, onay, girişte kod, kurtarma kodları, hassas işlem öncesi yeniden doğrulama |
| Parola bağlantıları | davet, parolamı unuttum, yeniden davet |
| Birimler | ağaç, kart, ekleme/düzenleme/taşıma/pasife alma, birim türleri |

Diğer ekranlar (anketler, gönderim, raporlar, kişiler ...) henüz yalnız frontend'deki sahte
API ile çalışır.

## Kurulum

Node sürümü `.nvmrc` ile sabit (22.23.4).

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

## Komutlar

| Komut | Ne yapar |
| --- | --- |
| `npm run start:dev` | Geliştirme sunucusu (dosya değişince yeniden başlar) |
| `npm run build` / `npm run start:prod` | Derleme / derlenmiş sürümü çalıştırma |
| `npm run typecheck`, `npm run lint` | Tür kontrolü, lint |
| `npm test` | Birim testleri |
| `npm run test:e2e` | Uçtan uca testler (gerçek veritabanına, yalnız `e2e-*` kiracılarına yazar) |
| `npm run db:migrate` | Bekleyen SQL dosyalarını uygular |
| `npm run seed:packages` | Hazır yetki paketlerini her kiracıya yazar (tekrar çalıştırılabilir) |
| `npm run seed:units`, `npm run seed:demo-users` | Örnek birimler ve deneme kullanıcıları |
| `npm run invite:user` | Kullanıcıya parola belirleme bağlantısı üretir |
| `npm run db:cleanup-sessions` | Süresi geçmiş oturumları siler |
| `npm run audit:verify` | Denetim kaydı zincirini doğrular (yalnız okur) |
| `npm run db:types` | Veritabanından tür dosyasını yeniden üretir |

## Canlıya alırken

- `NODE_ENV=production` yazılmalı. Yazılmazsa oturum çerezi http üzerinden de gider (sunucu
  açılışta uyarır). `LOG_RESET_LINKS` canlıda yazılmaz; yalnız geliştirmede sıfırlama
  bağlantısını günlükte görmek içindir.
- `PANEL_URL` panelin gerçek adresi olmalı: çerezli isteğe yalnız bu köken izinlidir.
- Nginx arkasında `TRUST_PROXY=true`; doğrudan erişilen sunucuda boş bırakılır.
- Veritabanına süper kullanıcıyla (`postgres`) değil, yalnız bu veritabanına yetkili ayrı bir
  kullanıcıyla bağlanılmalı.
- Giriş hız sınırı süreç belleğinde tutulur; birden fazla süreç çalışacaksa Nginx `limit_req`
  eklenmeli. İçerik güvenlik politikası (CSP) da Nginx'te tanımlanır.
