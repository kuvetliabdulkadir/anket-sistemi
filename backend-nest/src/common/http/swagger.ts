// Swagger arayüzü: /api/dokuman (JSON: /api/dokuman-json).
// Canlıda kapalı, SWAGGER_UI=true ile açılır.
// Şemalar DTO'lardan üretilir (nest-cli.json'daki @nestjs/swagger eklentisi).
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Adres, global '/api' öneki dahil. */
const YOL = 'api/dokuman';

/** Kurulduysa true döner. */
export function swaggerKur(app: INestApplication, uretim: boolean, zorla: boolean): boolean {
  if (uretim && !zorla) return false;

  const ayar = new DocumentBuilder()
    .setTitle('Anket Sistemi API')
    .setDescription(
      [
        'Panelin ve doldurma uygulamasının kullandığı uçlar.',
        '',
        '**Kimlik.** Giriş `POST /api/auth/login` ile yapılır; yanıt httpOnly bir oturum çerezi',
        'bırakır ve sonraki isteklerde başka bir şey gerekmez (JWT yok). Hassas izni olan',
        'kullanıcı, `POST /api/auth/totp` ile 6 haneli kodu girmeden yetkilendirilmez. Telefon',
        'açma gibi hassas işlemler ayrıca son 5 dakika içinde kod girilmiş olmasını ister (step-up).',
        '',
        '**Hata biçimi.** Bütün hatalar aynı zarfla döner: `{ code, details? }`. `code` sabit bir',
        'metindir (ör. `PERSON_CONFLICT`) ve çeviriyi ekran yapar; `details` alan bazlı bilgi taşır.',
        '',
        '| Durum | Anlamı |',
        '| --- | --- |',
        '| 400 | Gövde ya da sorgu biçimi geçersiz (doğrulama katmanı) |',
        '| 401 | Oturum yok ya da süresi geçti (`UNAUTHENTICATED`) |',
        '| 403 | İzin yok, 2FA kurulu değil ya da step-up gerekiyor |',
        '| 404 | Kayıt yok **ya da kullanıcının kapsamı dışında** |',
        '| 409 | Çakışma: tekillik, sürüm damgası ya da iş kuralı |',
        '| 422 | Alan bazlı doğrulama (`VALIDATION`) |',
        '',
        '**Kapsam.** Yönetici yalnız kendi birim ağacındaki kayıtları görür. Kapsam dışı kayıt',
        '"bulunamadı" olarak döner: var olduğunu söylemek bile bilgi sızdırmak olurdu.',
        '',
        '**Tek seferlik işlemler.** İçe aktarmayı uygulama uçları `Idempotency-Key` başlığı ister;',
        'aynı anahtar ikinci kez gelirse iş tekrarlanmaz, ilk sonucun kopyası döner.',
      ].join('\n'),
    )
    .setVersion('1.0')
    .addTag('Genel Bakış', 'Panel ana sayfa özetleri, trendler ve sistem durumu')
    .addTag('Kimlik', 'Giriş, çıkış, parola, iki adımlı doğrulama (TOTP)')
    .addTag('Oturum', 'Giriş yapan kullanıcının kendi bilgileri ve izinleri')
    .addTag('Birimler', 'Kurum ağacı: birimler ve bayiler')
    .addTag('Birim aktarma', 'Excel ile toplu birim ağacı içe aktarma')
    .addTag('Kişiler', 'Çalışan, müşteri ve paydaş kayıtları')
    .addTag('Kişi rolleri', 'Kişi rol tanımları ve yönetimi')
    .addTag('Gruplar', 'Statik ve dinamik gönderim kitleleri')
    .addTag('İçe aktarma', 'Excel ile kişi aktarma ve pasife alma')
    .addTag('Anket', 'Tekil anket oluşturma, düzenleme, soru yönetimi, yayınlama ve arşivleme')
    .addTag('Anketler', 'Anket listesi, kategoriler, şablonlar, kütüphane ve rapor erişimi')
    .addTag('Gönderim', 'Anket gönderim sihirbazı, hedef kitle önizleme ve anket bazlı gönderimler')
    .addTag('Gönderimler', 'Gönderim dalgaları ve tekrarlayan gönderim planlarının yönetimi')
    .addTag('Otomatik gönderim', 'Olay tabanlı otomatik anket gönderim kuralları, olay türleri ve alanları')
    .addTag('Doldurma', 'Katılımcıların anket doldurma ve oturum kilidi yenileme uçları')
    .addTag('Raporlar', 'Anket sonuçları, soru kırılımları, katılımcı listeleri ve dışa aktarma')
    .addTag('Aksiyonlar', 'Aksiyon kayıtları, durum geçişleri, notlar ve takipçiler')
    .addTag('Otomatik aksiyon', 'Koşula bağlı otomatik aksiyon kuralları ve genel ayarları')
    .addTag('Bildirimler', 'Kullanıcının uygulama içi bildirimleri ve okundu işaretleme')
    .addTag('Abonelik', 'Katılımcıların iletişim tercihleri ve abonelikten çıkma uçları')
    .addTag('Portal', 'Aksiyon portalı ayarları ve deneme (sandbox) işlemleri')
    .addTag('Dış API', 'Dış entegrasyonlar için API anahtarları ve olay kaynağı ayarları')
    .addTag('Yöneticiler', 'Panel kullanıcıları, rol paketleri ve yetkiler')
    .addTag('Ayarlar', 'Genel ayarlar, marka, iletişim kanalları, kişi kaynağı ve saklama süreleri')
    .addTag('İşlem günlüğü', 'Değiştirilemez denetim kaydı: okuma ve dışa aktarma')
    .addTag('Sistem', 'Sağlık kontrolü ve izin kataloğu')
    .build();

  const dokuman = SwaggerModule.createDocument(app, ayar);

  SwaggerModule.setup(YOL, app, dokuman, {
    jsonDocumentUrl: `${YOL}-json`,
    customSiteTitle: 'Anket Sistemi API',
    swaggerOptions: {
      docExpansion: 'none',
      filter: true,
      // Deneme isteklerinde oturum çerezi gitsin.
      withCredentials: true,
    },
  });

  return true;
}
