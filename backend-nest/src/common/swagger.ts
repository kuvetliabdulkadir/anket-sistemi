// Swagger arayüzü: /api/dokuman (JSON: /api/dokuman-json).
// Canlıda kapalı, SWAGGER_UI=true ile açılır.
// Şemalar DTO'lardan üretilir (nest-cli.json'daki @nestjs/swagger eklentisi).
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { SESSION_COOKIE } from '../modules/auth/cookie.js';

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
    .setVersion('Faz 1')
    .addCookieAuth(SESSION_COOKIE, { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE })
    .addTag('Kimlik', 'Giriş, çıkış, parola, iki adımlı doğrulama (TOTP)')
    .addTag('Birimler', 'Kurum ağacı: birimler ve bayiler')
    .addTag('Kişiler', 'Çalışan, müşteri ve paydaş kayıtları')
    .addTag('Gruplar', 'Statik ve dinamik gönderim kitleleri')
    .addTag('İçe aktarma', 'Excel ile kişi aktarma ve pasife alma')
    .addTag('Yöneticiler', 'Panel kullanıcıları, rol paketleri ve yetkiler')
    .addTag('Oturum', 'Giriş yapan kullanıcının kendi bilgileri ve izinleri')
    .addTag('Ayarlar', 'Genel ayarlar ve saklama süreleri')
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
