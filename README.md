# Anket Sistemi

Kurumların müşteri, bayi ve çalışanlarından geri bildirim toplaması için geliştirilmiş, kurumun kendi sunucusunda çalışan anket platformu. Anket hazırlanır, doğru kişilere SMS, WhatsApp veya e-postayla gönderilir, giriş gerektirmeden doldurulur. Sonuçlar yetkiye göre raporlanır, düşük puanlar için aksiyon açılıp takip edilir.

## Neden gerekli

Hazır anket araçları tek tek anket göndermek için yeterlidir. Ama kurum içinde düzenli geri bildirim toplamak isteyen bir şirket şu sorunlarla karşılaşır:

1. **Veri kurum dışına çıkar.** Müşteri telefonları, e-postaları ve cevaplar üçüncü taraf bir buluta gider. KVKK açısından risklidir.
2. **Kime gönderileceği elle belirlenir.** Kişi listeleri Excel'den kopyalanır, birim ve bayi yapısı araçta yoktur. Liste eskir, yanlış kişiye gider.
3. **Gönderim tek kanaldır.** E-posta okunmaz, SMS pahalıdır. Kanallar arasında sıra veya yedek yoktur.
4. **Olaydan sonra otomatik anket gönderilemez.** Teslimat, servis veya satış sonrası anket elle tetiklenir, çoğu zaman unutulur.
5. **Herkes her raporu görür ya da kimse görmez.** Birim yöneticisinin yalnız kendi birimini görmesi, anonimliğin korunması zordur.
6. **Kötü puan kaybolur.** Düşük puan raporda bir satır olarak kalır, kimse sahiplenmez, müşteriye dönüş yapılmaz.

## Ne sunuyor

Bu sistem bu sorunları tek yerde çözer:

1. **Kurumun kendi sunucusunda çalışır (on-prem).** Kişi bilgileri veritabanında şifreli tutulur, veri kurum dışına çıkmaz.
2. **Rehber sistemin içindedir.** Birim ağacı, kişiler, roller ve gruplar panelden yönetilir. Excel'den ya da kurumun ERP/İK sisteminden otomatik çekilir.
3. **Çok kanallı gönderim.** SMS, WhatsApp ve e-posta sıralı veya birlikte kullanılır. Bir kanal başarısız olursa sıradaki denenir.
4. **Olaya bağlı otomatik anket.** Dış sistem "teslimat yapıldı" gibi bir olay gönderir, kurala uyan kişiye anket kendiliğinden gider.
5. **Yetki ve kapsam.** Her yönetici yalnız kendi birimini ve alt birimlerini görür. Anonim anketlerde kişi kimliği raporda açılmaz.
6. **Kötü puandan aksiyona.** Düşük cevap otomatik aksiyon açar, sorumluya bildirim gider, aksiyon kapanana kadar takip edilir.

## Nasıl çalışır

1. Yönetici panelde anketi hazırlar ve yayınlar.
2. Gönderim sihirbazında hedef kitle (birim, grup, rol) ve kanallar seçilir. Gönderim hemen, ileri bir tarihte ya da tekrarlayan dönemlerle yapılır.
3. Kişiye tek kullanımlık, imzalı bir bağlantı gider. Kişi giriş yapmadan anketi doldurur.
4. Cevaplar raporlara düşer. Yetkili kişi sonuçları birim, dönem ve soru bazında inceler, dışa aktarır.
5. Düşük puanlı cevaplar için aksiyon açılır, ilgili kişiye iletilir ve sonuçlanana kadar izlenir.

## Özellikler

### 1. Kimlik ve yetki
- Kendi giriş sistemi; davet bağlantısıyla parola kurma, parola sıfırlama
- TOTP ile iki adımlı giriş, kurtarma kodları
- Hassas işlemlerde (telefon açma, ham yorum görme vb.) yeniden doğrulama
- 26 izin kodu (8'i hassas), hazır yetki paketleri: İK, birim yöneticisi, rapor izleyici
- Birim bazlı kapsam: yönetici yalnız kendi birimini ve alt birimlerini görür
- Bir kişiye birden çok rol verilebilir

### 2. Kurum ve rehber
- Birim ağacı: ekleme, taşıma, birim aktarımı geçmişi
- Kişiler: telefon ve e-posta şifreli saklanır, telefon numarası gerekçe yazılarak açılır
- Kişi kartında kanal engelleri (geçersiz numara, abonelikten çıkma) ve engel kaldırma
- Sabit gruplar ve kurala göre kendini güncelleyen gruplar
- Excel'den kişi ve birim içe aktarma; önizleme, eşleme ve hata satırı indirme
- Kurumun ERP/İK sisteminden zamanlanmış kişi ve birim eşitleme (alan eşleme, emniyet eşiği, çalışma geçmişi)

### 3. Anket oluşturucu
- 17 soru tipi: tek/çoklu seçim, açılır liste, evet/hayır, yıldız puan, NPS, anlam farkı ölçeği, matris, sıralama, kısa/uzun metin, çoklu metin, tekrarlı liste, sayı, tarih, fotoğraf ve belge yükleme
- Koşullu soru mantığı (bir cevaba göre soru gösterme/atlama)
- Taslak, yayın ve sürüm kilidi; cevap gelen anketin yapısı bozulmaz
- Aynı anketi iki kişi düzenlerse çakışma uyarısı
- Şablonlar, soru bankası, kategoriler, rapor etiketleri
- Anonim anket seçeneği; anonimlik izin katmanında korunur
- Anket devri (sahibini değiştirme), klasör düzeni

### 4. Fotoğraf ve belge soruları
- Fotoğraf yükleme: konum bilgisi (EXIF) silinir, WebP'ye çevrilir, iPhone (HEIC) fotoğrafları da kabul edilir
- PDF, Word, Excel ve CSV belge yükleme
- Fotoğraf ve belge için ayrı adet sınırı, kurum geneli depolama sınırı
- Aynı soruda aynı fotoğrafın iki kez yüklenmesi engellenir
- Word, Excel ve CSV dosyaları indirmeden tarayıcıda açılır; tam ekran fotoğraf görüntüleyici

### 5. Gönderim
- Çok kanallı gönderim sihirbazı: SMS, WhatsApp, e-posta
- Kanalları sıralı (biri başarısızsa sonraki) veya birlikte kullanma
- Geçersiz numarada WhatsApp atlanır, SMS hatasında uygun kanala geçilir
- İleri tarihli gönderim, hatırlatma, tekrarlayan dönemler (aylık, üç aylık, yıllık)
- Hatırlatma ve yeniden gönderim kişinin güncel iletişim bilgisi ve iznine göre yapılır
- Başarısız gönderim listesi ve yeniden deneme
- Gönderim öncesi hedef kitle önizlemesi ve deneme SMS'i

### 6. Olaya bağlı otomatik gönderim
- Dış sistem olay gönderir (ör. teslimat, servis kaydı); kurala uyan kişiye anket gider
- Kuruma özel olay türleri ve alanları, işlem keşfi ve ankete bağlama
- Excel ile toplu olay yükleme; bulunamayan bayi için öneri, yeni kayıt veya atlama
- Kural duraklatma: kim, ne zaman, hangi sebeple durdurdu
- Gelen olay günlüğü; atlanan, yetkisiz ve hatalı istekler ayrı listelenir
- İsteğe bağlı HMAC imzası ile güvenli olay alımı

### 7. Mesajlar
- Mesaj şablonları ve kurum bazında düzenlenebilir hazır davet/hatırlatma metinleri
- Mesaj değişkenleri: `{ad}`, `{soyad}`, `{birim}`, `{kurum}`, `{olay_tarihi}` ve olay alanları
- SMS sağlayıcısı, Meta WhatsApp Cloud API, SMTP e-posta
- WhatsApp webhook'u: iletim durumu, gelen DUR/İPTAL mesajları
- E-postada tek tıkla abonelikten çıkma

### 8. Anket doldurma
- Giriş gerektirmeyen, telefonda rahat açılan hafif ekran
- Tek kullanımlık imzalı bağlantı, cihaz kilidi; başka cihaza SMS koduyla geçiş
- Yarım kalan cevap şifreli ara kayıtla saklanır
- Açık uçlu yorumlarda kişisel bilgi (telefon, e-posta vb.) otomatik maskelenir
- Sunucu tarafında cevap doğrulama

### 9. Raporlar
- Genel Bakış panosu: aktif anketler, cevap oranları, başarısız otomatik işler
- Soru bazında grafikler, birim ve dönem karşılaştırması
- Anonimlik eşiği: az cevaplı grupta sonuç gösterilmez
- Anket bazında rapor erişimi: standart ya da yalnız seçilen kişiler
- Yorumlar maskeli gösterilir; ham hali gerekçe ve denetim kaydıyla açılır
- Fotoğraf galerisi, belge görüntüleme ve indirme
- PDF ve Excel dışa aktarma, indirmeden önce önizleme
- Müşteri takip listesi

### 10. Aksiyon takibi
- Düşük cevapta kendiliğinden aksiyon: kurala göre ya da kuralsız otomatik mod, tek cevap veya toplu rapor tetikleyicisi
- Aksiyonu girişsiz bir bağlantıyla paylaşma (cihaz kilidi ve SMS kodu)
- Kurumun talep portalında otomatik talep açma ve durum takibi
- Panel bildirimleri

### 11. Dış sistem bağlantıları
- API anahtarıyla dış uçlar: olay gönderme, birim/bayi aktarma, aksiyon sorgulama
- Kapsamlı anahtarlar (her anahtar yalnız izinli işi yapar)
- Swagger (OpenAPI) belgesi

### 12. Yönetim
- Değiştirilemez, hash zincirli denetim kaydı; kayıt türleri ve alanlar Türkçe
- Veri saklama süreleri (süresiz seçeneği dahil), eski verinin otomatik temizlenmesi
- Açık ve koyu tema, açık/koyu için ayrı kurum logosu
- Her ekranda sayfa bilgisi yardım çekmecesi

## Güvenlik

- **Satır düzeyi güvenlik (PostgreSQL RLS):** 83 tabloda kurum kapsamı veritabanında zorlanır. Uygulama RLS'i aşamayan bir rolle bağlanır; kod hatası olsa bile bir kurum diğerinin verisini göremez.
- **Şifreleme:** telefon ve e-posta uygulama anahtarıyla şifreli; arama için ayrı karma değer tutulur.
- **İmzalı bağlantılar:** doldurma, aksiyon paylaşımı ve abonelik bağlantıları imzalı ve süreli.
- **Girdi doğrulama:** tüm uçlarda DTO doğrulama, SVG logolarda XML temizliği, hız sınırı.
- **Denetim:** önemli her işlem kimin, ne zaman, ne yaptığıyla kaydedilir; kayıt sonradan değiştirilemez.

## Teknoloji

| Katman | Kullanılan |
| --- | --- |
| Sunucu | NestJS (modüler monolit, 27 modül), Node.js 24 |
| Veritabanı | PostgreSQL 16 (RLS, ltree, pgcrypto), 93 numaralı SQL göçü |
| Arayüz | React 19, TypeScript, Vite; iki uygulama + dört ortak paket (npm workspaces) |
| Test | Vitest, Supertest, Playwright |
| Kurulum | systemd + Nginx veya Docker Compose |
| CI | GitHub Actions: tip kontrolü, lint, testler, haftalık yedek geri yükleme provası, canlıya yayın |

## Klasörler

| Klasör | İçerik |
| --- | --- |
| `backend-nest/` | API sunucusu (300 uç), göçler (`src/db/sql/`), testler. Ayrıntı: [backend-nest/README.md](backend-nest/README.md) |
| `frontend/apps/panel` | Yönetim paneli |
| `frontend/apps/fill` | Anket doldurma uygulaması |
| `frontend/packages/` | Soru tipleri ve belge görüntüleyici, API sözleşmesi, çeviriler, arayüz bileşenleri. Ayrıntı: [frontend/README.md](frontend/README.md) |
| `docker/`, `docker-compose.yml` | Konteynerle kurulum. Ayrıntı: [docker/BENİOKU.md](docker/BENİOKU.md) |
| `deploy/` | Nginx ve systemd örnekleri, yedekleme betikleri, canlı güncelleme betiği |
| `tools/` | Geliştirme araçları ve örnek kurum entegrasyonu |
| `.github/workflows/` | CI ve yayın işleri |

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

Toplam 1.881 test. E2E testleri gerçek PostgreSQL üzerinde, RLS açıkken çalışır.

| Katman | Komut | Dosya / test |
| --- | --- | --- |
| Sunucu birim | `npm run test:unit` (backend-nest) | 85 / 639 |
| Sözleşme | `npm run test:contract` (backend-nest) | 4 / 41 |
| Sunucu + veritabanı E2E | `npm run test:e2e` (backend-nest) | 172 / 1.081 |
| Arayüz birim | `npm run test:unit` (frontend) | 9 / 55 |
| Ekran testleri | `npm run test:e2e` (frontend) | 13 / 57 |
| Canlı ekran testleri | `npm run test:e2e:live` (frontend) | 2 / 8 |

E2E testleri ayrı `anket_test` veritabanında çalışır; ilk kurulumda `npm run db:test:prepare` çalıştırın. Ayrıntı: [backend-nest/test/README.md](backend-nest/test/README.md), [frontend/tests/README.md](frontend/tests/README.md).

## Canlıya alma

- `deploy/guncelle.sh` sunucuyu tek komutla günceller: yedek, `git pull`, derleme, göç, servis yeniden başlatma, ön yüz yayını, Nginx kuralları, şema değiştiyse yedek geri yükleme provası.
- Günlük yedek ve geri yükleme provası: [deploy/backup/BENİOKU.md](deploy/backup/BENİOKU.md)
- Uygulanmış bir SQL göçü değiştirilmez; her değişiklik yeni numaralı dosyayla yapılır.

## Lisans

Kuruma özel, lisanssız (UNLICENSED). İzinsiz kullanılamaz ve dağıtılamaz.
