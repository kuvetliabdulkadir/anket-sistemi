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
    .setDescription('Panelin ve doldurma uygulamasının kullandığı uçlar. Kimlik oturum çerezinden gelir.')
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
