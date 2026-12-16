# RLS açıkken tüm E2E testleri

Proje kökünde çalıştırın.

```sh
node tools/rls-e2e.mjs
```

## İlk kurulum

- Projenin `.nvmrc` dosyasındaki Node.js sürümünü ve npm'i kullanın.
- `backend-nest` ve `frontend` dizinlerinde bağımlılıklar kurulu olmalı.
  Yeni bir kopyada kök dizinden `npm --prefix backend-nest ci` ve
  `npm --prefix frontend ci` çalıştırın.
- Docker çalışır durumda olmalı. İlk kullanımda Docker, `postgres:16-bookworm`
  imajını indirir. Yerel Playwright yapılandırması Google Chrome kullanır.
  CI ortamında Playwright Chromium kurulu olmalı.

## Kapsam

1. Betik kaynakları geçici bir dizine kopyalar ve kurulu bağımlılıkları kullanır.
   Mevcut `.env` dosyalarını kopyalamaz. Geçici PostgreSQL yalnızca
   `127.0.0.1` üzerinde otomatik seçilen bir portu dinler.
2. Migration ve izin kataloğunu kurar. Uygulama `anket_api` rolüyle çalışır.
   Test verilerini hazırlayan ve denetleyen bağlantılar ayrı yetkili rol kullanır.
   `docker/test-rls.mjs` kapsamı, kurum ayrımını ve havuz davranışını sınar.
3. Tüm backend E2E dosyalarını performans testleri dahil çalıştırır.
4. Gerçek API ile Playwright senaryolarını çalıştırır. Fotoğraf senaryosunu
   içerik özeti almak için tekrar çalıştırır. Yedeği ikinci bir test veritabanına
   yükler, RLS denetimini ve fotoğraf doğrulamasını tekrarlar.
5. Veritabanı kullanmayan sahte API tarayıcı testlerini çalıştırır.

Başarısız bir aşama sonraki aşamaları durdurur ve komut sıfırdan farklı
çıkış kodu döndürür. Sonuçları terminalden izleyin. Geçici dosyalar, yedek ve
konteyner normal çıkışta ve test hatasında kaldırılır. Süreç zorla kapatılırsa
ilk satırdaki benzersiz `anket-e2e-...` konteyner adını kullanarak
`docker rm -f -v <konteyner-adı>` ile yalnız o çalıştırmayı temizleyebilirsiniz.
