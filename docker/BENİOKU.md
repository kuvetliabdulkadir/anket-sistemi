# Docker ile kurulum

Sunucuda Linux konteynerlerini çalıştıran Docker ve Compose v2.24 veya üzeri gerekir. Aşağıdaki komutları depo kökünde, aynı Linux kabuğunda çalıştırın.

1. Ortam dosyasını hazırlayın.

   ```sh
   umask 077
   cp .env.docker.example .env.docker
   chmod 600 .env.docker
   export COMPOSE_ENV_FILES=.env.docker
   docker run --rm node:24-slim node -e "for (let i = 0; i < 3; i++) console.log(require('crypto').randomBytes(32).toString('hex'))"
   docker run --rm node:24-slim node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   İlk komutun üç çıktısını sırasıyla `DB_PASSWORD`, `DB_APP_PASSWORD` ve `DB_MIGRATION_PASSWORD` olarak yazın. İkinci komutun çıktısı `APP_ENCRYPTION_KEY` değeridir. Anahtarı veritabanı yedeğinden ayrı saklayın. `PUBLIC_URL` için sonuna eğik çizgi eklemeden kurumun HTTPS adresini girin. `PANEL_URL`, `FILL_URL` ve `CORS_ORIGINS` bu adresten türetilir. Yanlış köken, kaydetme sırasında `403 ORIGIN_FORBIDDEN` hatasına yol açabilir. Yeni kabukta tekrar `export COMPOSE_ENV_FILES=.env.docker` çalıştırın veya her komutta `docker compose --env-file .env.docker` kullanın.

2. Varsayılan `COMPOSE_PROFILES=db` ile PostgreSQL 16, kalıcı `dbdata` biriminde çalışır. `db-roles`, `anket_api` ve `anket_migrator` rollerini hazırlar. `migrate` hizmeti göçleri, izin kataloğunu ve API yetkilerini uygular. API ancak bu işlem başarılı olduğunda açılır.

   Harici PostgreSQL 16 için `COMPOSE_PROFILES=` bırakın. DBA, ayrı oturum açma rolleri `anket_api` ve `anket_migrator` ile veritabanını hazırlamalı ve saat dilimini `Europe/Istanbul` yapmalıdır. Göç rolü uygulama veritabanına ve varsa uygulama şemaları ile nesnelerine sahip olmalı. Her iki rol de başka rollere üyelik, süper kullanıcı ve yönetim yetkileri olmadan oluşturulmalı. `DATABASE_URL` değerinde `anket_api`, `MIGRATION_DATABASE_URL` değerinde `anket_migrator` kullanılmalı. `ltree` ve `pgcrypto` kurulumu DBA tarafından önceden yapılabilir.

3. Sistemi başlatın ve ilk yönetici ile yetki paketlerini oluşturun.

   ```sh
   docker compose build
   docker compose up -d --wait
   docker compose ps
   docker compose run --rm --no-deps migrate node dist/db/seeds/seed-admin.js admin@kurum.com
   docker compose run --rm --no-deps migrate node dist/db/seeds/seed-packages.js
   docker compose run --rm --no-deps migrate node dist/db/seeds/seed-content.js --file icerik/hazir-icerik.json
   docker compose run --rm --no-deps migrate node dist/db/seeds/seed-content.js --file icerik/hazir-icerik.json --apply
   ```

   Yönetici betiğinin ürettiği parolayı güvenli biçimde kaydedin. Aynı adresle tekrar çalıştırılırsa parola değişir. Paketler ilk kiracı oluşturulduktan sonra elle yüklenir. Hazır şablonlar ve soru bankası isteğe bağlıdır. `--apply` olmadan rapor verir, `--apply` ile eksik kayıtları yükler. Zamanlayıcı için API tek kopya çalışır.

4. Sunucudaki TLS vekilini `127.0.0.1:8080` adresine yönlendirin. Dış vekil `Host`, gerçek istemci IP adresiyle **üzerine yazılmış** `X-Forwarded-For` ve `X-Forwarded-Proto: https` iletmelidir. İki vekil için `TRUST_PROXY=2` kullanılır. Giriş ve 2FA kontrolünü genel HTTPS adresinden yapın. Ayarlar → Genel ekranında kurum adını ve logoyu, Pano’da zamanlayıcıyı kontrol edin.

5. Güncelleme öncesi yedek alın. Ardından `git pull`, `docker compose build` ve `docker compose up -d --wait` çalıştırın. Alan adı değiştiğinde adres web imajına gömüldüğü için `docker compose build web` ve `docker compose up -d` gerekir. Göçler (ör. 091–093: fotoğraf/belge sınırı ve belge yükleme) ve Nginx kuralları (raporda ve doldurma ekranında belgeyi tarayıcıda açma) bu adımlarla kendiliğinden uygulanır; ek bir şey yapmanız gerekmez. Günlükler için `docker compose logs -f api` kullanın.

   **Tek rolden geçiş.** Var olan `DB_USER`, `DB_PASSWORD` ve `APP_ENCRYPTION_KEY` değerlerini saklayın. Yedek aldıktan sonra iki yeni parola oluşturun, ilk adımdaki iki bağlantı adresini kullanın ve yazma yapan eski API'yi durdurun. Aynı Compose projesi ve `dbdata` birimiyle `docker compose up -d --wait` çalıştırın. `db-roles` uygulama şemaları ve göç defterinin sahipliğini yeni göç rolüne aktarır. Veriler yerinde kalır. `docker compose logs db-roles migrate` ile geçişi izleyin.

Yerleşik veritabanının yedeğini Linux kabuğunda alın. `down -v` veritabanı birimini siler.

```sh
umask 077
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc anket' > anket.dump
```

## 080 sürümüne geçiş

Önce yedek alın ve eski API süreçlerini durdurun. Yeni API ve
`080_tenant_rls.sql` birlikte devreye girmeli. Eski API kurum kapsamını
ayarlamadığı için yeni politikalarla kayıtları göremez. Önceki sürüme dönmek
gerekirse aynı sürüme ait yedeği ayrı bir veritabanına geri yükleyip doğrulayın.

API için tabloların sahibi olmayan `anket_api` rolünü kullanın. PostgreSQL'e
doğrudan veya oturum bazlı havuz üzerinden bağlanın. Kysely her fiziksel
bağlantıda ilk kullanımda ve kapsam değiştiğinde `anket.tenant` ayarını yazar.
Bu ayarı havuz dışında değiştirmeyin ve oturumu sıfırlamayın. İşlem bazlı PgBouncer bu
ayarın bir sonraki sorguda aynı bağlantıda kalmasını garanti etmez.

Oturum, dış API anahtarı ve anket veya aksiyon bağlantısı çözüldükten sonra
sorgular kurum kapsamındadır. Kurum belirlenmemiş bir sorgu hiçbir kurum satırını
görmez. Giriş, bağlantı çözümleme, webhook ve zamanlayıcı gibi kurumlar arası işler
`system` kapsamını kodda açıkça (`runAsSystem`) ister. RLS, kurum filtresi unutulan
sorgulara karşı ek koruma sağlar. Uygulama rolü bu ayarı değiştirebildiğinden
veritabanı kimlik bilgilerini gizli tutun. Yeni bir kuruma özel tablo eklerken
aynı migration içinde politikalarını da tanımlayın.

Yalıtılmış bir test kurulumunda API rolüyle kapsam ve havuz testini çalıştırın.
Test işlemi geri alınır, kimlik dizileri ilerleyebilir.

```sh
docker compose exec -T api node --input-type=module < docker/test-rls.mjs
```

Web konteyneri UID 101 ile 8080 portunu dinler. Dışarıdaki `WEB_PORT`
değişmez. Bellek sınırı API, migration ve PostgreSQL için ayrı ayrı 2 GiB,
web için 512 MiB ve rol kurulumu için 256 MiB'dir. Büyük içe aktarmalar
öncesinde bu sınırları kurulumun yüküne göre gözden geçirin.
