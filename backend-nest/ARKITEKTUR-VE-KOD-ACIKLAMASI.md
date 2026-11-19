# Backend-Nest: klasör yapısı ve kod açıklaması

> Bu belge backend klasörünün yapısını, dosyaların sorumluluklarını ve önemli kod yollarının nedenlerini açıklar. Kaynak dosyaların davranışı değiştirilmiyor. `.env`, `node_modules/`, `dist/` ve üretilen `.db-doc.json` dosyasının içeriği kopyalanmıyor; bunların hassas/üretilmiş olma ihtimali vardır.

## İçindekiler

1. [Kapsam ve mimari](#1-kapsam-ve-mimari)
2. [İstek nasıl işlenir](#2-istek-nasıl-i̇şlenir)
3. [Uygulamanın başlangıcı](#3-uygulamanın-başlangıcı)
4. [Kimlik doğrulama ve yetki](#4-kimlik-doğrulama-ve-yetki)
5. [Ortak yardımcılar](#5-ortak-yardımcılar)
6. [Veritabanı katmanı ve komutları](#6-veritabanı-katmanı-ve-komutları)
7. [İş modülleri](#7-i̇ş-modülleri)
8. [SQL şema göçleri](#8-sql-şema-göçleri)
9. [Testler ve yapılandırmalar](#9-testler-ve-yapılandırmalar)
10. [Dosyaların tam envanteri](#10-dosyaların-tam-envanteri)

## 1. Kapsam ve mimari

`backend-nest/`, NestJS ve PostgreSQL kullanan API sunucusudur. Modüler monolit yaklaşımı vardır: tek uygulama/süreç içinde farklı iş alanları modüllere ayrılmıştır. Bu tercih, başlangıçta dağıtık servislerin ağ ve işletim karmaşıklığını getirmeden sorumlulukları ayırır.

```text
backend-nest/
├── src/                 Uygulama kaynak kodu
│   ├── modules/         İş alanları (auth, people, groups, units…)
│   ├── common/          Birden çok alanın kullandığı yardımcılar
│   ├── db/              Bağlantı, SQL göçleri, seed ve DB CLI komutları
│   ├── audit/           Değiştirilemez denetim kaydı zinciri
│   └── health/          Sağlık kontrolü API'si
├── test/                Gerçek HTTP/API ve veritabanı davranış testleri
├── tools/db-doc/        Şemadan Markdown dokümanı üretme araçları
├── package.json         Çalıştırma komutları ve paketler
├── package-lock.json    NPM bağımlılık ağacının sabitlenmiş çözümü
├── tsconfig*.json       TypeScript derleme kapsamı ve kuralları
├── nest-cli.json        Nest derleyici/CLI ayarları
├── vitest.config*.ts    Birim ve E2E test ayarları
└── .env.example         Ortam ayarlarının örnek isimleri
```

`dist/` TypeScript derlemesinin JavaScript çıktısı, `node_modules/` indirilmiş paketlerdir. Kaynak düzenleme noktaları değildir. `.env` yerel sırlar barındırabilir ve bu belgeye alınmamıştır. `src/db/types.generated.ts` ise kaynak kodda durmasına rağmen veritabanı şemasından otomatik üretilen tip dosyasıdır.

Katmanların nedeni:

| Katman | Sorumluluk | Örnek |
|---|---|---|
| Controller | HTTP rota, parametre, durum kodu ve yanıt | `auth.controller.ts` |
| DTO | Gelen gövde/sorgu verisinin şekli ve temel doğrulaması | `dto/login.dto.ts` |
| Guard/decorator | Oturum/izin kontrolü ve endpoint metaverisi | `session.guard.ts` |
| Service | İş kuralları, birden fazla adımı koordine etme | `auth.service.ts` |
| Repository | SQL/Kysely sorguları ve transaction içindeki veri işlemleri | `auth.repository.ts` |
| Ortak servis | Alanlar arası işlevler | `audit.service.ts`, `crypto.ts` |

Bu ayrım kodu test etmeyi ve değişiklik etkisini sınırlamayı kolaylaştırır. Her satırın anlamı, ait olduğu fonksiyonda ve dosya açıklamasında ele alınmalıdır; sırf katmana göre açıklama yeterli değildir. Aşağıdaki bölümler akışları ve dosya gruplarını kodun gerçek sorumluluğuyla açıklar.

## 2. İstek nasıl işlenir

Örneğin giriş isteğinde:

1. `main.ts` HTTP sunucusunu, çerez çözümleyiciyi, `/api` önekini, CORS'u ve genel DTO doğrulamasını kurar.
2. `LoginRateLimitGuard` aynı istemci IP'sinden aşırı sık isteği engeller.
3. `AuthController` JSON gövdesini `LoginDto` olarak alır; IP/User-Agent bilgisini çıkarır.
4. `AuthService.login` hesabın bulunması, parola, kilit ve TOTP kurallarını uygular.
5. `AuthRepository` kullanıcıyı sorgular; oturum ve sayaç değişikliklerini PostgreSQL'e yazar.
6. `AuditService` giriş olayını aynı transaction içinde hash zincirine ekler.
7. Controller oturum kimliğini `httpOnly` çerez yapar; istemciye yalnız yönlendirme için gereken bayrakları döner.
8. Hata olursa `ApiExceptionFilter` ortak `{ code, fields? }` API biçimine dönüştürür.

Bir korumalı iş isteğinde sıralama `SessionGuard → PermissionGuard → Controller → Service → Repository` olur. Guard sırası önemlidir: izin guard'ı kullanıcıyı oturum guard'ının isteğe eklediği `req.user` içinden alır.

## 3. Uygulamanın başlangıcı

### `src/main.ts`

`bootstrap` Nest uygulamasını kurar. `ConfigService` ortam ayarlarını okur. Helmet güvenlik başlıklarını ekler; CSP bilinçli olarak burada kapalıdır. `cookieParser` oturum çerezini ayrıştırır. `setGlobalPrefix('api')` bütün controller rotalarına `/api` ekler. `ValidationPipe` DTO dışı alanları reddeder ve değerleri DTO tiplerine dönüştürür. `ApiExceptionFilter` tüm hataları API sözleşmesine uyarlar.

`TRUST_PROXY` yalnız Nginx gibi güvenilir ters vekil arkasında ayarlanmalıdır; Express'e kaç vekile güveneceğini söyler. `CORS_ORIGINS` virgülle ayrılmış tam kökenleri toplar. CORS callback'i listede olmayan `Origin` değerini reddeder; `credentials` yalnız `PANEL_URL` kökeni için açılır, çünkü kimlik çerezi panel kökenine özgü tutulmak istenmiştir. `enableShutdownHooks` kapanışta DB havuzunun kapatılmasını sağlar. Swagger üretimde ayrıca açılmadıkça kurulmaz. Son olarak `PORT` (varsayılan 3000) dinlenir ve üretim dışında uyarı loglanır.

`kokenOf` URL'den yalnız `scheme://host:port` kısmını çıkarır; hatalı URL için `null` döndürür, böylece yanlış yapılandırma tesadüfen izinli kökenle eşleşmez. `await bootstrap()` uygulamanın açılmasını bekler.

### `src/app.module.ts`

Kök Nest modülüdür. `ConfigModule.forRoot({ isGlobal: true, cache: true })` ortam ayarlarını bir kez yükleyip tüm modüllerde erişilebilir yapar. Kalan `imports` uygulama alanlarını bağlar: DB, audit, health ve auth/groups/me/people/permissions/units. Modül sınıfı kendi başına iş mantığı içermez; Nest'in nesne grafiğini kurma noktasıdır.

### `src/modules/health/health.module.ts`, `health.controller.ts`

Modül health controller'ını kaydeder. `GET /api/health`, Kysely üzerinden `select now()` çalıştırdığı için yalnız Node sürecinin değil PostgreSQL erişiminin de çalıştığını denetler; `status`, DB durumu ve UTC zamanını döndürür. İzleme/Nginx bu uçtan basit sağlık kontrolü yapabilir.

### `src/common/http/swagger.ts`

`swaggerKur(app, uretim, zorla)`: üretimde `SWAGGER_UI=true` değilse `false` döner ve arayüz açılmaz. `DocumentBuilder` başlık/açıklama/sürüm, oturum çerezi güvenlik şeması ve etiketleri belirler. `createDocument` controller/DTO metaverisinden OpenAPI üretir. `setup` UI'ı `/api/dokuman`, JSON'u `/api/dokuman-json` adresine kurar; `withCredentials` deneme isteklerinde çerezin kullanılmasını sağlar.

## 4. Kimlik doğrulama ve yetki

### Modül ve HTTP uçları

#### `src/modules/auth/auth.module.ts`

Auth controller'larını, servislerini, repository'lerini ve guard'larını Nest'e kaydeder. `exports`, başka modüllerin oturum/izin guard'ları ve izin servisi gibi sağlayıcılara erişmesini sağlar. Modül bu sayede auth kodunu tek alanda tutarken `people`/`units` gibi modüllerin güvenlik katmanını tekrar yazmasını önler.

#### `src/modules/auth/auth.controller.ts`

`POST /auth/login` IP hız sınırını çalıştırır, DTO'dan e-posta/parolayı alır, servis girişini çağırır ve dönen session ID'yi çerez yapar. Yanıtta parola/özet değil `mustChangePassword` ve `needsTotp` yönlendirme bayrakları vardır.

`POST /auth/logout`, `SessionGuard` ile mevcut oturumu alır. `AllowPasswordChange` ve `AllowTotpPending` bu özel durumda çıkışa izin verir. Servis oturumu iptal eder ve audit yazar; controller tarayıcı çerezini temizler.

`POST /auth/password`, geçerli (gerekirse geçici) oturumdan mevcut/yeni parolayı alır ve değişikliği servise bırakır. `cerezAyarlari` üretim durumuna göre cookie seçeneklerini merkezi `cookie.ts` fonksiyonundan alır. Controller SQL yazmıyor; bu, HTTP katmanının DB şemasına bağlanmasını önler.

#### `src/modules/auth/auth.service.ts`

`AuthService` iş akışını yönetir. E-posta bulunmazsa sahte Argon2 özetiyle de doğrulama yapması, kullanıcı keşfini yanıt süresinden zorlaştırır. Pasif kullanıcıda doğru parola olmadan hesap durumunu açığa çıkarmaz. Başarısız parola ve TOTP denemelerini hata atmadan önce ayrı transaction'da kalıcılaştırır: hata transaction içinde atılırsa rollback denetim izini de silebilirdi.

Başarılı parola sonrası oturum ve audit tek transaction'dadır. TOTP açıksa session `totp_pending` olur ve sayaç kod doğrulanana kadar sıfırlanmaz; değilse diğer oturumlar iptal edilir. `basarisizKaydet`, sayaç sınırına ulaşınca kilidi kaydeder. `logout` session iptali ve audit'i birlikte yapar. `changePassword` mevcut parolayı doğrular, güç kuralını kontrol eder, Argon2 özeti üretir, mevcut oturum haricindekileri iptal eder ve audit yazar.

#### `src/modules/auth/auth.repository.ts`

SQL'in ve transaction işlemlerinin evidir. `LoginUser` ile `SessionUser` sorgu sonuçlarının güvenli, belirgin tiplerini tanımlar. `transaction` servis callback'ini Kysely transaction'ında çalıştırır. `findUserByEmail` küçük/büyük harf ayrımını kaldırır, temizlenmiş kullanıcıyı dışlar ve iki kayıt sınırıyla belirsiz çoklu eşleşmeyi reddeder; TOTP onayını `exists` ile alır.

`registerFailedLogin` sayaç artırıp sınıra erişince `locked_until` yazar. `registerSuccessfulLogin` sayaç/kilidi sıfırlamayı TOTP tamamlanmasına kadar erteleyebilir. `createSession` IP, User-Agent, sona erme ve TOTP bekleme bayrağıyla oturum ekler. `touchSession`, geçerli oturumun son görülme zamanını yeniler, sonra yalnız aktif/temizlenmemiş kullanıcıyı alır. `revokeSession`, `revokeOtherSessions` ve parola metotları oturum/parola durumunu günceller.

İzin sorguları `getRolePermissions`, `getSpecialGrants`, `getScopeRows` ile rol, süreli ek izin ve birim kapsamı verilerini toplar. Süresi geçmiş rol/ek izinleri koşullarla dışlar. Repository HTTP cevabı üretmez; SQL'e özgü iş burada kalır.

#### Oturum/yetki yardımcı dosyaları

- `session.guard.ts`: çerezdeki ID'yi repository ile doğrular, `req.user` yazar. TOTP bekleyen oturuma yalnız açıkça izin verilen (kod doğrulama/çıkış/me) rotaları; ilk parola değişikliği gereken kullanıcıya yalnız işaretli rotaları açar. `AllowPasswordChange` ve `AllowTotpPending` handler/class metaverisi üretir.
- `current-user.decorator.ts`: controller parametresine `@CurrentUser()` koyarak guard'ın eklediği kullanıcıyı sağlar. Guard unutulmuşsa sessiz `undefined` yerine programlama hatası üretir.
- `permission.guard.ts`: `@RequirePermission(...)` metaverisini okur, tüm gerekli kodların kullanıcının etkin izinlerinde bulunmasını ister. Hassas kodlarda TOTP kurulumunu da zorunlu kılar. Hesaplanan yetkiyi `req.yetki` içine koyar.
- `permissions.service.ts`: etkin izinleri süper admin kataloğu, roller ve süreli özel izinlerin birleşimiyle kurar; rol adlarını birleştirip kapsamı `scope.ts`'e hesaplatır.
- `scope.ts`: rol atamalarını birleşim olarak dar bir kapsam nesnesine indirger. Birim yolu yoksa sınırsız; `includeDescendants` true ise ltree alt ağacı; false ise tam yol anlamına gelir. Üst alt-ağaç kapsamı zaten karşılıyorsa tekrarları kaldırır. `scopeCovers` birimin erişilebilir olup olmadığını belirler.
- `cookie.ts`: `anket_session`, sekiz saatlik süre, `httpOnly`, `sameSite=lax`, üretimde `secure` ve domain yazmama tercihlerini tek noktada toplar. Domain verilmemesi çerezi panel hostuna sınırlamaya yardımcı olur.
- `password.ts`: Argon2id hash/verify işlemleri. Hash algoritma parametrelerini hash içinde taşıdığından ileride ayarlar değişse bile eski hash doğrulanabilir. `verifyPassword` bozuk/null hash'i `false` yapar. `isStrongEnough` minimum uzunluk, harf ve rakam arar.

### TOTP / ikinci aşama doğrulama

- `totp.controller.ts`: kurulum (`setup`), onay (`confirm`), kaldırma, giriş kodu (`verify`) ve hassas işlem tekrar doğrulama (`stepup`) HTTP uçlarını tanımlar. QR sunucuda data URL olarak üretilir. Login rate guard ve `AllowTotpPending` kod ekranını kısıtlar.
- `totp.service.ts`: secret üretme/şifreleme, kurulum onayı, kurtarma kodu üretimi, kod tekrarını önleme, TOTP kaldırma politikası, hatalı kod kilidi ve step-up kurallarını koordine eder. Başarılı kod session'ı tamamlar ve diğer session'ları kapatır. Kurtarma kodları düz biçimde bir kez döner, DB'de hash'lenir.
- `totp.repository.ts`: `iam.user_totp`, recovery code ve session tablolarına Kysely sorguları. Onaylı secret üstüne yazmayı DB koşuluyla da engeller; böylece eşzamanlı istekte servis kontrolü aşılsa bile güvenlik korunur.
- `totp.ts`: saf kriptografik/format yardımcıları; TOTP setup/verify ve kurtarma kodu üretme/hash/eşleştirme işlerini servis katmanından ayırır.
- `stepup.guard.ts`: hassas işlem öncesi yakın zamanda TOTP doğrulanmış `stepup_at` kontrolü. Süre dolduysa `STEPUP_REQUIRED` hatası verir; `RequireStepUp` endpoint metaverisi sağlar.
- `dto/totp.dto.ts`: kod ve gerekçe alanlarının tipi/uzunluk/format doğrulamaları.

### Davet ve parola kurma/sıfırlama

- `password-token.controller.ts`: davet/sıfırlama token'ını inceleme ve parolayı kurma (oturumsuz, token taşıyan) rotalarını; ayrıca forgot-password ve yönetici davet/yeniden davet rotalarını tanımlar. Kullanıcı varlığını ele vermemek için forgot yanıtı her zaman `204` olur. Yönetici davetleri şimdilik süper admin ile sınırlandırılmıştır.
- `password-token.service.ts`: kullanıcı oluşturma/davet, reset talebi, token inceleme ve parola kurma kuralları. DB'de yalnız token hash'i tutulur; kullanım transaction'ında token harcanır, parola değişir, tüm oturumlar kapatılır ve audit yazılır. E-posta gönderme gelecekte eklendiğinde bağlantı üretme/doğrulama akışı korunabilir.
- `password-token.repository.ts`: token kaydı, tek kullanımlı tüketim, kullanıcı bulma/oluşturma, e-posta tekrarı ve oturum iptali SQL'i. `use` koşullu UPDATE ile aynı token'ı eşzamanlı iki kez kullanmayı engeller.
- `password-token.ts`: 32 rastgele bayt token, SHA-256 özeti, timing-safe kıyas ve panel bağlantısı oluşturma gibi yan etkisiz fonksiyonlar.
- `dto/password-token.dto.ts`: davet, unutulan parola ve parola belirleme gövdelerini doğrular.

## 5. Ortak yardımcılar

`src/common/`, modüller arasında kopya kod oluşmasını önler.

- `api-error.ts`: `ApiError` HTTP durumu ile frontend'in çevireceği sabit hata kodunu taşır; `errors` sık kullanılan hataları aynı adlarla üretir.
- `api-exception.filter.ts`: beklenmeyen hatanın ayrıntısını istemciye sızdırmadan loglar ve `SERVER_ERROR` döner. Bilinen `ApiError` gövdesini korur, ValidationPipe mesajlarını alan bazlı `VALIDATION_FAILED` biçimine çevirir.
- `crypto.ts`: AES-256-GCM ile hassas alan şifreleme/açma. Anahtarın 32 bayt olmasını doğrular. Paket sürüm baytı, nonce, şifreli veri ve doğrulama etiketini saklar; yanlış anahtar/kurcalama açma sırasında hata üretir.
- `keys.ts`: anahtardan HKDF ile etiketli alt anahtarlar çıkarır. Şifreleme ve kör indeks için ayrı anahtar kullanımı amaçlanır. `blindIndex` HMAC-SHA256 kullanır; düz SHA-256 düşük entropili telefon numaralarının sözlükle bulunmasını kolaylaştırabileceği için tercih edilmemiştir.
- `phone.ts`: Türkiye cep numarasını normalize eder, maskeler, son dört haneyi verir, açık biçimde gösterilecek numarayı biçimlendirir. Doğrulama ve saklama formatını ortaklaştırır.
- `text.ts`: boşlukları teke indirir, Türkçe küçük harf/fold uygular, adları Türkçe kuralla baş harf büyütür ve referans kodlarını boşluksuz/büyük harf yapar.
- `permissions.ts`: izin kataloğunun kod içindeki kaynağıdır. Her izin için modül ve hassaslık bilgisi vardır. Seed ve katalog endpoint'i aynı listeden beslenir; `SENSITIVE_CODES` TOTP/step-up kurallarınca kullanılır.
- `request-ip.ts`: istemcinin doğrudan uydurabileceği `X-Forwarded-For` başlığını okumaz; Express'in güven ayarına göre `req.ip` değerini IP olarak doğrular. User-Agent uzunluğunu sınırlayarak saklar.
- `rate-limit.guard.ts`: IP başına süreç belleğinde kayan sabit pencere sayacı tutar, süresi dolan girdileri periyodik temizler ve limitte `429` döner. Tek süreç için basit çözümdür; birden çok süreçte sayaç paylaşılmaz.
- `swagger.ts`: OpenAPI belgesini üretim koşuluna göre açar ve çerez güvenlik tanımını ekler.
- `*.spec.ts`: ilgili saf yardımcıların/guard'ların beklenen girdilerdeki davranışını doğrular; adları ana dosyaya göre eşleşir.

## 6. Veritabanı katmanı ve komutları

### Bağlantı ve tipler

- `src/db/db.module.ts`: tek global `DATABASE` sağlayıcısını kurar. `DATABASE_URL` zorunlu, `DB_POOL_MAX` varsayılan 10'dur. Shutdown hook'ta Kysely havuzunu kapatır.
- `src/db/kysely.ts`: `pg` Pool ve `PostgresDialect` ile tipli Kysely örneğini kurar; bağlantı kurulumunu 5 saniyede zaman aşımına uğratır. Modüller sorguları kendi repository dosyalarında tutar.
- `src/db/types.generated.ts`: PostgreSQL tablolarının TypeScript karşılığıdır; otomatik üretilir, elle iş mantığı yazılan dosya değildir. `npm run db:types` yeniler.
- `src/db/scripts/migrator.ts`: `src/db/sql` dosyalarını alfabetik/sıra numaralı sırayla bulur, `schema_migrations` içinde uygulanmışları atlar. Her dosyayı kendi transaction'ında çalıştırıp başarıda kayıt eder; hatada yalnız o göçü rollback eder. Böylece tekrar çalıştırma güvenlidir.
- `src/db/seeds/cli-arg.ts`: Windows `cmd.exe`/npm katmanının özel karakterler için argümana eklediği `^` kaçışlarını çözer; gerçek `^` karakterini çift kaçış durumunda korumayı hedefler. Spec dosyası bu fonksiyonu sınar.

### Yönetim ve seed betikleri

- `reset.ts`: yerel veritabanı şemalarını ve migration kaydını siler. `NODE_ENV=production` ve localhost dışı URL'de bilerek durur. Yıkıcı bir geliştirme komutudur.
- `seed-admin.ts`: ilk kiracıyı oluşturur veya bulur, Argon2 ile süper admin parolasını kurar/günceller. Windows argüman kaçışını çözer ve yazılan hash'in parolayı doğruladığını kontrol eder.
- `invite-user.ts`: terminalden davet token'ı üretip hash'ini DB'ye kaydeder; düz token'ı panel bağlantısı olarak bir kez gösterir. Kullanıcı parolasını kendisi kurar.
- `seed-permissions.ts`: `common/security/permissions.ts` kataloğunu DB ile upsert yoluyla eşitler; katalogdan kaldırılmış izinleri ilişkileri olabileceği için otomatik silmez, raporlar.
- `seed-units.ts`: temel birim türlerini ve kök organizasyon birimini ekler. Tekrar çalışmada var olanı korur. Kök yolunu ID öğrenildikten sonra yazar; ilk birim geçmişini de oluşturur.
- `seed-people.ts`: yalnız üretim dışı deneme kişileri ekler; sabit, gerçek dışı telefon aralığı kullanır; telefonu/e-postayı şifreler ve kör indeks üretir. `--temizle` yalnız kendi `DENEME-` kayıtlarını temizler.
- `seed-groups.ts`: statik/dinamik ve pasif örnek grupları kurar; üretimde çalışmaz. Dinamik grubun kuralı saklanır, statik üyelikler ilişki tablosuna yazılır.
- `seed-demo-users.ts`: farklı rol ve kapsamlara sahip yerel demo hesapları yaratır/günceller. İzin kataloğu, roller, rol izinleri ve birim kapsamlarını örnekler.
- `cleanup-sessions.ts`: yedi günden eski sona ermiş/iptal edilmiş oturumları siler, önce/sonra adetlerini yazar.
- `verify-audit.ts`: audit satırlarını kiracı bazında sayfalayarak okur, hem hash bağlantısının hem satır içeriği hash'inin doğru olduğunu kontrol eder; salt okunurdur.
- `cli-arg.spec.ts`: komut argümanı kaçış çözümlemesini birim test eder.

### SQL göçleri (`src/db/sql/`)

Numaralı dosya adları göç sırasını belirler. Uygulanmış dosyayı değiştirmek yerine yeni numara eklemek gerekir; migration tablosu yalnız dosya adını ve uygulama zamanını kaydeder.

| Dosya | Şema alanı / amaç |
|---|---|
| `001_schemas_and_types.sql` | Mantıksal şemalar ve özel tiplerin başlangıç temeli. |
| `002_sys.sql` | Sistem/kiracı tabloları. |
| `003_org.sql` | Birim türleri ve hiyerarşik organizasyon yapısı. |
| `004_iam.sql` | Kullanıcı, rol, izin ve rol atama temeli. |
| `005_people.sql` | Kişi, birim ataması, grup ve üyelik tabloları. |
| `006_survey.sql` | Anket tanımı tabloları. |
| `007_dist.sql` | Anket dağıtım/gönderim altyapısı. |
| `008_resp.sql` | Yanıt verisi. |
| `009_report.sql` | Raporlama yapıları. |
| `010_act.sql` | Uygulama/işlem kayıt alanı. |
| `011_audit.sql` | Denetim logu, hash zinciri ve değişmezlik kuralları. |
| `012_privacy_guards.sql` | Gizlilik ve veri erişim korumaları. |
| `013_retention_functions.sql` | Saklama/retention işlevleri. |
| `014_remove_portal.sql` | Kaldırılan portal yapısına ilişkin şema temizliği. |
| `015_named_link_in_anonymous.sql` | Anonim anket ve isimli bağlantı modeline ilişkin değişiklik. |
| `016_auth_tables.sql` | Oturum, TOTP ve kimlik tabloları/alanları. |
| `017_session_totp_pending.sql` | TOTP bekleyen oturum durumu. |
| `018_password_tokens.sql` | Davet/parola sıfırlama token tabloları. |
| `019_unit_detail_fields.sql` | Birim kartı ayrıntı alanları. |
| `020_unit_history_note.sql` | Birim geçmişine not alanı. |
| `021_people_fields.sql` | Kişi alanlarındaki eklemeler. |
| `022_group_fields.sql` | Grup alanlarındaki eklemeler. |

SQL dosyalarının her birindeki ifadeler tablo/indeks/kısıt/fonksiyon oluşturur veya şemayı genişletir. Bu tabloda isimlerinden anlaşılabilen rol özetlenmiştir; bir kolonun tipi veya constraint'i için ilgili SQL dosyasının kendisi asıl kaynaktır.

## 7. İş modülleri

### `modules/me/`

- `me.module.ts`: `MeController`'ı modüle kaydeder.
- `me.controller.ts`: `GET /api/me` oturum kullanıcısını, etkin izinlerini, TOTP/parola durumunu frontend sözleşmesindeki nesneye dönüştürür. `pendingCount` henüz veri ilişkisi olmadığı için sabit 0'dır. `hassasVarMi` kullanıcıda hassas izin bulunup TOTP'nin açık olmadığını hesaplar.

### `modules/permissions/`

- `permissions.module.ts`: Auth modülünden oturum altyapısını kullanacak izin controller'ını bağlar.
- `permissions.controller.ts`: katalog endpoint'ini yalnız oturum açmış süper yöneticiye açar; cevabı `common/security/permissions.ts` kataloğundan üretir.

### `modules/units/`

- `units.module.ts`: Auth güvenlik katmanını, controller/service/repository'yi kaydeder; repository'yi People modülünün birim doğrulaması için dışa açar.
- `units.controller.ts`: ağaç/kart okuma ve create/update/move/deactivate/reactivate/type uçlarını HTTP rotalarına bağlar. Controller guard ve izin beyan eder, işi service'e verir. Kalıcı silme yerine pasifleştirme geçmiş referansları korur.
- `units.service.ts`: birim kuralları, kullanıcı kapsamı, alan doğrulama ve audit koordinasyonunu üstlenir.
- `units.repository.ts`: birim ağacı/kartı, ltree path ve geçmişi için SQL'i yürütür.
- `units.types.ts`: birim API modellerinin/ara sonuçlarının TypeScript tipleri.
- `dto/unit.dto.ts`: birim gövdesi, parent taşıma ve tür verilerinin doğrulaması.

### `modules/people/`

- `people.module.ts`: Auth ve Units modüllerini alır; controller/service/repository ve telefon şifreleme servisini kurar. Units bağımlılığı kişi birimini doğrulamak içindir.
- `people.controller.ts`: liste, dışa aktarma, tekrar kontrolü, detay, oluşturma/düzenleme, toplu işlem, geçmiş, pasife alma, telefonu gösterme ve aktifleştirme rotaları. Sınıf seviyesinde oturum+izin guard'ları vardır; `people.manage` her uçta gerekir. Telefon gösterme gibi hassas işlerin kayıt/ek kontrolleri servis içinde yapılır.
- `people.service.ts`: kişi iş kuralları, sayfalama/filtre, kapsama, tekrar/benzer kayıt kontrolü, grup/birim değişiklikleri, geçmiş ve audit akışının merkezi. Geniş bir dosya olduğundan işlevler metotlara ayrılmıştır; işlem kuralları controller'a taşınmamıştır.
- `people.repository.ts`: kişi, atama, grup, tarihçe ve arama sorgularının SQL/Kysely katmanı.
- `people-crypto.service.ts`: ana anahtardan telefon şifreleme ve blind-index alt anahtarlarını çıkarıp kişisel veriyi saklama/açma/arama için ortaklar.
- `people.types.ts`: liste, detay, duplicate check, geçmiş ve bulk yanıt modelleri.
- `dto/person-body.dto.ts`: kişi oluşturma/düzenleme gövdesi validasyonu.
- `dto/people-query.dto.ts`: liste/export filtre ve sayfalama sorgu parametreleri.
- `dto/bulk.dto.ts`: toplu kişi eylemlerinin gövdesi.

### `modules/groups/`

- `groups.module.ts`: Auth, People ve Units bağımlılıklarını alır. Üyelik kişilerini ve birim kapsamını doğrulayabilmek için bu modüller gerekir.
- `groups.controller.ts`: grup liste/detay/önizleme, oluşturma/düzenleme, üyelik ekleme/çıkarma ve durum değiştirme rotaları. Okuma rotaları oturum ve kapsamla sınırlanır; yazma rotaları `groups.manage` ister.
- `groups.service.ts`: statik/dinamik kural değerlendirme, kapsam, üyelik ve audit iş kuralları.
- `groups.repository.ts`: grup ve üye kayıtlarının SQL'i.
- `groups.types.ts`: grup listesi, detay ve önizleme tipleri.
- `dto/group-body.dto.ts`: grup özellikleri/kural gövdesi validasyonu.
- `dto/members.dto.ts`: üyelik işlemlerindeki kişi ID listesi doğrulaması.
- `dto/preview.dto.ts`: kaydetmeden kural önizleme parametreleri.

### Tür dosyalarının amacı

`*.types.ts` çalışma anında kod üretmez; fonksiyonların hangi alanları alıp verdiğini derleme anında kontrol eder. DTO ise runtime doğrulaması yapar. Bu ikisini ayırmak önemlidir: TypeScript tipi dışarıdan gelen JSON'u kendiliğinden doğrulamaz, DTO decorator'ları doğrular.

## 8. SQL şema göçleri

Göçler kronolojik ve birbiri üzerine eklenen değişikliklerdir. `migrator.ts` dosya adına göre sıralar ve `schema_migrations` tablosundan uygulanmış olanları atlar. Her göçün kendi transaction'ı vardır. Bir göç hata verirse o dosya rollback edilir ve sonraki göçlere geçilmez. Bu nedenle geçmişte uygulanmış bir dosyayı değiştirmek mevcut veritabanıyla kod arasında fark yaratır; ileri düzeltme yeni göç olmalıdır.

`src/db/types.generated.ts` türleri göçlerin veya canlı şemanın kolon adlarını TS tarafına taşır. Tür üretmek şemayı değiştirmez; migration çalıştırmak şemayı değiştirir.

## 9. Testler ve yapılandırmalar

### Test dosyaları

`src/**/*.spec.ts` birim testleri: saf metin/telefon/kriptografi/parola/cookie/TOTP/scope fonksiyonlarını ve guard kararlarını küçük girdilerle sınar. İsimler ana dosyaya göre seçilmiştir.

`test/*.e2e-spec.ts` HTTP uçlarını Nest test uygulaması ve veritabanı ile sınar:

- `auth.e2e-spec.ts`: giriş, çıkış, parola ve oturum akışları.
- `totp.e2e-spec.ts`: TOTP kurulum, doğrulama ve kurtarma senaryoları.
- `stepup.e2e-spec.ts`: hassas işlem öncesi yeniden doğrulama.
- `password-token.e2e-spec.ts`: davet ve parola sıfırlama bağlantıları.
- `people.e2e-spec.ts`: kişi uçları, kapsam ve kurallar.
- `units.e2e-spec.ts`: birim ağacı ve birim değişiklikleri.

E2E README'ye göre gerçek DB kullanır ve yalnız `e2e-*` kiracılarına yazar; çalıştırmadan önce `.env` hedef veritabanını anlamak gerekir.

### Yapılandırma dosyaları

- `package.json`: npm script'leri ve runtime/dev bağımlılıkları. `build` derler, `typecheck` tip denetler, `lint` statik kuralları, `test` Vitest'i, `start:dev` watch sunucusunu çalıştırır. `db:*` ve `seed:*` script'leri önce Nest build alıp `.env` ile derlenmiş CLI betiğini çalıştırır. `db:reset` veri silen yerel geliştirme komutudur.
- `package-lock.json`: bağımlılık sürümlerinin tekrarlanabilir kurulumu için npm çözüm ağacı.
- `tsconfig.json`: TypeScript hedefi/modül çözümleme ve derleyici kontrolleri.
- `tsconfig.build.json`: derlemeye girecek kaynakları ve build dışı dosyaları belirler.
- `nest-cli.json`: Nest CLI kaynak kökü/derleyici ayarları ve Swagger metadata eklentisi.
- `vitest.config.ts`: birim testleri, tsconfig path çözümleme ve Vitest çalışma ayarları.
- `vitest.config.e2e.ts`: E2E test keşfi ve farklı ortam ayarları.
- `oxlint.json`: lint kurallarının etkinleştirilmesi/istisnaları.
- `.prettierrc`: biçimlendirme tercihleri.
- `.env.example`: değişken adları ve örnek yapı; gerçek parolalar/anahtarlar `.env` dosyasına konur.
- `README.md`: kurulum, gerçek uçların kapsamı, komutlar ve canlıya alma notları.
- `tools/db-doc/1-dump.cjs`: veritabanı kataloğu/şema bilgisini sorgulayıp JSON ara çıktısı üretir.
- `tools/db-doc/2-build.cjs`: ara JSON ve kuyruk metninden Markdown şema dokümanı kurar.
- `tools/db-doc/tail.md`: üretilen DB dokümanına eklenecek sabit açıklama/kuyruk metni.

NPM komutlarının ayrıntılı listesi `README.md` ve `package.json` script'lerinde yer alır. Önemli kullanım örnekleri:

```powershell
npm run start:dev       # Dosya izleyerek API'yi geliştirme modunda açar.
npm run build           # src TypeScript kodunu dist JavaScript'e derler.
npm run typecheck       # Türleri kontrol eder, uygulamayı başlatmaz.
npm run db:migrate      # Bekleyen numaralı SQL göçlerini uygular.
npm run seed:permissions # İzin kataloğunu DB'ye eşitler.
npm run seed:packages   # Hazır yetki paketlerini (src/db/seeds/system-packages.ts) yazar.
npm test                # Birim testlerini çalıştırır.
npm run test:e2e        # Ayrı e2e Vitest ayarıyla gerçek API testlerini çalıştırır.
```

## 10. Dosyaların tam envanteri

Envanter, kaynak dosyaları gözden kaçırmamak için eklenmiştir. `*.spec.ts` ve `test/*.e2e-spec.ts` dosyaları ana kodun davranışını sınar; `types.generated.ts` ve DB doküman çıktıları üretilmiştir.

### `src/`

| Dizin | Dosyalar |
|---|---|
| Kök | `main.ts`, `app.module.ts` |
| `audit/` | `audit.module.ts`, `audit.service.ts` |
| `health/` | `health.module.ts`, `health.controller.ts` |
| `common/` | `api-error.ts`, `api-exception.filter.ts`, `crypto.ts`, `crypto.spec.ts`, `keys.ts`, `keys.spec.ts`, `permissions.ts`, `phone.ts`, `phone.spec.ts`, `rate-limit.guard.ts`, `request-ip.ts`, `swagger.ts`, `text.ts`, `text.spec.ts` |
| `db/` | `db.module.ts`, `kysely.ts`, `types.generated.ts`, `migrator.ts`, `cli-arg.ts`, `cli-arg.spec.ts`, `reset.ts`, `seed-admin.ts`, `invite-user.ts`, `seed-permissions.ts`, `seed-units.ts`, `seed-people.ts`, `seed-groups.ts`, `seed-demo-users.ts`, `cleanup-sessions.ts`, `verify-audit.ts` |
| `db/sql/` | `001_schemas_and_types.sql`, `002_sys.sql`, `003_org.sql`, `004_iam.sql`, `005_people.sql`, `006_survey.sql`, `007_dist.sql`, `008_resp.sql`, `009_report.sql`, `010_act.sql`, `011_audit.sql`, `012_privacy_guards.sql`, `013_retention_functions.sql`, `014_remove_portal.sql`, `015_named_link_in_anonymous.sql`, `016_auth_tables.sql`, `017_session_totp_pending.sql`, `018_password_tokens.sql`, `019_unit_detail_fields.sql`, `020_unit_history_note.sql`, `021_people_fields.sql`, `022_group_fields.sql` |
| `modules/auth/` | `auth.module.ts`, `auth.controller.ts`, `auth.service.ts`, `auth.repository.ts`, `cookie.ts`, `cookie.spec.ts`, `current-user.decorator.ts`, `permission.guard.ts`, `permission.guard.spec.ts`, `permissions.service.ts`, `scope.ts`, `scope.spec.ts`, `session.guard.ts`, `stepup.guard.ts`, `stepup.guard.spec.ts`, `password.ts`, `password.spec.ts`, `password-token.ts`, `password-token.controller.ts`, `password-token.service.ts`, `password-token.repository.ts`, `totp.ts`, `totp.spec.ts`, `totp.controller.ts`, `totp.service.ts`, `totp.repository.ts`, `dto/login.dto.ts`, `dto/change-password.dto.ts`, `dto/password-token.dto.ts`, `dto/totp.dto.ts` |
| `modules/me/` | `me.module.ts`, `me.controller.ts` |
| `modules/permissions/` | `permissions.module.ts`, `permissions.controller.ts` |
| `modules/units/` | `units.module.ts`, `units.controller.ts`, `units.service.ts`, `units.repository.ts`, `units.types.ts`, `dto/unit.dto.ts` |
| `modules/people/` | `people.module.ts`, `people.controller.ts`, `people.service.ts`, `people.repository.ts`, `people.types.ts`, `people-crypto.service.ts`, `dto/person-body.dto.ts`, `dto/people-query.dto.ts`, `dto/bulk.dto.ts` |
| `modules/groups/` | `groups.module.ts`, `groups.controller.ts`, `groups.service.ts`, `groups.repository.ts`, `groups.types.ts`, `dto/group-body.dto.ts`, `dto/members.dto.ts`, `dto/preview.dto.ts` |

### `test/` ve `tools/`

| Dizin | Dosyalar |
|---|---|
| `test/` | `auth.e2e-spec.ts`, `password-token.e2e-spec.ts`, `people.e2e-spec.ts`, `stepup.e2e-spec.ts`, `totp.e2e-spec.ts`, `units.e2e-spec.ts` |
| `tools/db-doc/` | `1-dump.cjs`, `2-build.cjs`, `tail.md` |

---

## Okuma notu

Bu doküman dosya rollerini ve önemli akışlardaki kod kararlarını açıklar; her kaynak dosyanın her fiziksel satırını aynen kopyalamaz. Satır içi yorumlar kodla birlikte değişebilir; kesin uygulama davranışında ilgili `.ts`/`.sql` kaynağı esas alınmalıdır. Özellikle büyük `people.service.ts`, `groups.service.ts`, `units.service.ts` ve uzun E2E testlerinde tek tek fonksiyonların tüm dallarını açıklamak için bu dosyaların fonksiyon bazında ayrı devam bölümleri gerekir.
