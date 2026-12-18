# Özbağ Anket Sistemi

Kurum içi anket platformu. Anket hazırlanır, SMS, WhatsApp veya e-postayla gönderilir. Kişiler giriş yapmadan doldurur. Sonuçlar raporlanır, düşük puanlara aksiyon açılır. Sunucu kurumun kendi altyapısında (on-prem) çalışır.

## Özellikler

- **Rehber:** birim ağacı, kişiler (telefon/e-posta şifreli), roller, sabit ve kurallı gruplar, Excel içe aktarma
- **Yetki:** yönetici paketleri (26 izin), TOTP iki adımlı giriş, hassas işlemde yeniden doğrulama
- **Anket oluşturucu:** 17 soru tipi (fotoğraf ve belge yükleme dahil), koşullu mantık, şablonlar, soru bankası, sürüm kilidi
- **Gönderim:** çok kanallı sihirbaz, tekrarlayan dönemler, dış sistem olaylarıyla otomatik gönderim, hatırlatma
- **Doldurma:** girişsiz bağlantı, cihaz kilidi, anonim anket desteği
- **Rapor ve aksiyon:** anonimlik eşiği, rapor erişim listesi, dışa aktarma, otomatik aksiyon ve takip
- **Güvenlik:** kurum kapsamlı satır düzeyi güvenlik (PostgreSQL RLS), değiştirilemez denetim kaydı
- **Dış sistemler:** dış API (olay, birim, aksiyon), WhatsApp webhook, kurum portalı bağlantısı

## Teknoloji

| Katman | Kullanılan |
| --- | --- |
| Sunucu | NestJS (modüler monolit), Node.js 24 |
| Veritabanı | PostgreSQL 16 (RLS, ltree, pgcrypto), numaralı SQL göçleri |
| Arayüz | React 19, TypeScript, Vite (npm workspaces) |
| Test | Vitest, Supertest, Playwright |
| Kurulum | systemd + Nginx veya Docker Compose |

## Klasörler

| Klasör | İçerik |
| --- | --- |
| `backend-nest/` | API sunucusu, göçler (`src/db/sql/`), testler. Ayrıntı: [backend-nest/README.md](backend-nest/README.md) |
| `frontend/` | Yönetim paneli (`apps/panel`), doldurma uygulaması (`apps/fill`), ortak paketler. Ayrıntı: [frontend/README.md](frontend/README.md) |
| `docker/`, `docker-compose.yml` | Konteynerle kurulum. Ayrıntı: [docker/BENİOKU.md](docker/BENİOKU.md) |
| `deploy/` | Nginx ve systemd örnekleri, yedekleme betikleri, canlı güncelleme betiği (`guncelle.sh`) |
| `tools/` | Geliştirme araçları ve örnek kurum entegrasyonu |
| `.github/workflows/` | CI, haftalık yedek geri yükleme provası, canlıya yayın |

## Yerelde çalıştırma

Gerekenler: Node.js 24.23.0 (`.nvmrc`), PostgreSQL 16.

```powershell
# Sunucu
cd backend-nest
npm install
cp .env.example .env          # veritabanı, APP_ENCRYPTION_KEY, PANEL_URL
npm run db:migrate
npm run seed:permissions
npm run seed:admin -- "ad@ornek.com" "Parola1234" "Ad Soyad"
npm run seed:packages
npm run start:dev             # http://localhost:3000/api

# Arayüz (ayrı terminal)
cd frontend
npm install
npm run dev:panel             # http://localhost:5173
npm run dev:fill              # http://localhost:5174
```

Docker ile kurulum için [docker/BENİOKU.md](docker/BENİOKU.md) dosyasına bakın.

## Testler

| Katman | Komut | Dosya / test |
| --- | --- | --- |
| Sunucu birim | `npm run test:unit` (backend-nest) | 85 / 639 |
| Sözleşme | `npm run test:contract` (backend-nest) | 4 / 41 |
| Sunucu + veritabanı E2E | `npm run test:e2e` (backend-nest) | 172 / 1.081 |
| Arayüz birim | `npm run test:unit` (frontend) | 9 / 55 |
| Ekran testleri | `npm run test:e2e` (frontend) | 13 / 57 |

E2E testleri ayrı `anket_test` veritabanında çalışır. İlk kurulum için `npm run db:test:prepare` çalıştırın. Ayrıntı: [backend-nest/test/README.md](backend-nest/test/README.md), [frontend/tests/README.md](frontend/tests/README.md).

## Canlıya alma

- Sunucuda tek komutla güncelleme: `deploy/guncelle.sh` (yedek, `git pull`, derleme, göç, servis yeniden başlatma, ön yüz yayını, Nginx kuralları, şema değiştiyse yedek geri yükleme provası)
- Yedekleme: [deploy/backup/BENİOKU.md](deploy/backup/BENİOKU.md)
- Uygulanmış bir SQL göçü değiştirilmez; her değişiklik yeni numaralı dosyayla yapılır.

## Lisans

Kuruma özel, lisanssız (UNLICENSED). İzinsiz kullanılamaz ve dağıtılamaz.
