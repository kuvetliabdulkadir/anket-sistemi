# Docker ile kurulum

Sunucuda Linux konteynerlerini çalıştıran Docker ve Compose v2.24 veya üzeri gerekir. Aşağıdaki komutları depo kökünde, aynı Linux kabuğunda çalıştırın.

1. Ortam dosyasını hazırlayın.

   ```sh
   umask 077
   cp .env.docker.example .env.docker
   chmod 600 .env.docker
   export COMPOSE_ENV_FILES=.env.docker
   docker run --rm node:24-slim node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   docker run --rm node:24-slim node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   İlk çıktıyı `DB_PASSWORD`, ikinciyi `APP_ENCRYPTION_KEY` olarak yazın. Anahtarı veritabanı yedeğinden ayrı saklayın. `PUBLIC_URL` için sonuna eğik çizgi eklemeden kurumun HTTPS adresini girin. `PANEL_URL`, `FILL_URL` ve `CORS_ORIGINS` bu adresten türetilir. Yanlış köken, kaydetme sırasında `403 ORIGIN_FORBIDDEN` hatasına yol açabilir. Yeni kabukta tekrar `export COMPOSE_ENV_FILES=.env.docker` çalıştırın veya her komutta `docker compose --env-file .env.docker` kullanın.

2. Varsayılan `COMPOSE_PROFILES=db` ile PostgreSQL 16, kalıcı `dbdata` biriminde çalışır. Harici PostgreSQL 16 için `COMPOSE_PROFILES=` bırakıp `DATABASE_URL` değerini kurumun bağlantı adresiyle değiştirin. DBA boş veritabanını hazırlamalı, `ltree` ve `pgcrypto` uzantılarını kurmalı, göç kullanıcısına şema oluşturma yetkisi vermeli ve veritabanı saat dilimini `Europe/Istanbul` yapmalıdır.

3. Sistemi başlatın ve ilk yönetici ile yetki paketlerini oluşturun.

   ```sh
   docker compose build
   docker compose up -d --wait
   docker compose ps
   docker compose exec api node dist/db/seeds/seed-admin.js admin@kurum.com
   docker compose exec api node dist/db/seeds/seed-packages.js
   docker compose exec api node dist/db/seeds/seed-content.js --file icerik/hazir-icerik.json
   docker compose exec api node dist/db/seeds/seed-content.js --file icerik/hazir-icerik.json --apply
   ```

   Yönetici betiğinin ürettiği parolayı güvenli biçimde kaydedin. Aynı adresle tekrar çalıştırılırsa parola değişir. API her açılışta göçleri uygular ve izin kataloğunu günceller. Paketler ilk kiracı oluşturulduktan sonra elle yüklenir. Hazır şablonlar ve soru bankası isteğe bağlıdır: `--apply` olmadan yalnız denetim raporu verir, `--apply` ile yükler; aynısı varsa atlar. Zamanlayıcı için API tek kopya çalışır.

4. Sunucudaki TLS vekilini `127.0.0.1:8080` adresine yönlendirin. Dış vekil `Host`, gerçek istemci IP adresiyle **üzerine yazılmış** `X-Forwarded-For` ve `X-Forwarded-Proto: https` iletmelidir. İki vekil için `TRUST_PROXY=2` kullanılır. Giriş ve 2FA kontrolünü genel HTTPS adresinden yapın. Ayarlar → Genel ekranında kurum adını ve logoyu, Pano’da zamanlayıcıyı kontrol edin.

5. Güncelleme öncesi yedek alın. Ardından `git pull`, `docker compose build` ve `docker compose up -d --wait` çalıştırın. Alan adı değiştiğinde adres web imajına gömüldüğü için `docker compose build web` ve `docker compose up -d` gerekir. Günlükler için `docker compose logs -f api` kullanın.

Yerleşik veritabanının yedeğini Linux kabuğunda alın. `down -v` veritabanı birimini siler.

```sh
umask 077
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc anket' > anket.dump
```
