// Uygulama açılışı: güvenlik başlıkları, çerez okuma, CORS, /api öneki ve DTO doğrulama.
// Panel ve doldurma ekranı aynı alan adında (/f yolu, karar 18 Kasım); CORS listesi ortamdan okunur.
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { json } from 'express';
import { AppModule } from './app.module.js';
import { ApiExceptionFilter } from './common/http/api-exception.filter.js';
import { izinliKokenler, kokenDenetimi } from './common/http/origin-check.js';
import { swaggerKur } from './common/http/swagger.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    // WhatsApp webhook imzası ham gövdeden doğrulanır (req.rawBody)
    rawBody: true,
  });
  const cfg = app.get(ConfigService);

  // Güvenlik başlıkları. CSP burada kapalı: panel ve anket statiklerini Nginx servis ediyor,
  // politikayı orada tanımlamak doğru yer (Faz 7).
  app.use(helmet({ contentSecurityPolicy: false }));

  // Oturum çerezini okumak için gerekli (httpOnly çerez + iam.sessions, B4).
  app.use(cookieParser());

  // CSRF ek katmanı: değiştiren istek başka kökenden (ör. kurumun başka alt alan adı) gelirse 403.
  // SameSite=Lax aynı ana alan adının alt alanlarını ayırmaz; bkz. common/http/origin-check.ts.
  app.use(kokenDenetimi(izinliKokenler((k) => cfg.get<string>(k))));

  // Gövde sınırı. Excel içe aktarma uçları 10 MB (panel en çok 10 MB / 20.000 satır kabul
  // ediyor, sheetReader.ts MAX_BYTES; 100 KB'ta ~500 satırı aşan önizleme 413 alıyordu).
  // Geri kalan her uç 2 MB (en büyüğü logo, ~700 bin karakter): her istekte 10 MB kabul
  // etmek, büyük gövdelerle sunucuyu yormayı kolaylaştırıyordu. İlk eşleşen ayrıştırıcı okur.
  app.use(['/api/imports', '/api/settings/events/import'], json({ limit: '10mb' }));
  app.useBodyParser('json', { limit: '2mb' });
  // Frontend bütün çağrıları /api altına yapıyor (packages/api/src/client.ts).
  app.setGlobalPrefix('api');

  // Gövdeleri DTO'lara göre doğrula; DTO'da tanımsız alan gelirse isteği reddet.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Her hata sözleşmedeki { code, fields? } biçiminde çıksın.
  app.useGlobalFilters(new ApiExceptionFilter());

  // İstemci IP'si: yalnız ters vekil arkasında X-Forwarded-For'a güvenilir.
  // Doğrudan erişilebilen bir sunucuda bu açık olursa istemci başlığı uydurup
  // denetim kaydına yanlış IP yazdırabilir, bu yüzden varsayılan KAPALI.
  //
  // 'true' = önümüzde TEK vekil var (Nginx). Express'in `true` değeri bütün zinciri
  // güvenilir sayar ve başlığın en solundaki, yani istemcinin kendi yazdığı değeri alır;
  // bu yüzden vekil sayısı verilir: yalnız son vekilin eklediği adres kabul edilir.
  // Birden fazla vekil varsa sayı yazılır (TRUST_PROXY=2).
  const vekil = cfg.get<string>('TRUST_PROXY');
  // Canlıda bilerek seçilmeli: Nginx arkasında yazılmazsa herkes 127.0.0.1 görünür; IP hız
  // sınırı herkesi tek kişi sayar ve kilitte "bilinen IP" istisnası herkese açılırdı.
  // Doğrudan erişilen (vekilsiz) sunucuda TRUST_PROXY=false yazılır.
  if (cfg.get<string>('NODE_ENV') === 'production' && !vekil?.trim()) {
    throw new Error(
      'TRUST_PROXY yazılmamış. Nginx arkasında TRUST_PROXY=true (iki vekil varsa 2), vekilsiz sunucuda TRUST_PROXY=false yazın.',
    );
  }
  if (vekil === 'true') app.set('trust proxy', 1);
  else if (vekil && /^[1-9]\d?$/.test(vekil)) app.set('trust proxy', Number(vekil));

  // Virgülle ayrılmış köken listesi.
  const origins = (cfg.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  // GÜVENLİK (Karar 13, çerez izolasyonu): çerezli isteğe yalnız PANEL kökeni izinlidir.
  // panel.* ile anket.* aynı "site" sayıldığı için SameSite çerezi doldurma sayfasından
  // gelen isteğe de eklenir; credentials izni doldurma kökenine de verilirse o sayfadaki
  // bir XSS panel oturumuyla istek atıp cevabı okuyabilirdi. Listedeki diğer kökenler
  // (doldurma) yalnız çerezsiz istek atabilir; doldurma uçları zaten oturum kullanmaz.
  // Kural: doldurma uygulaması API'ye kendi alan adı üzerinden (/api, Nginx) ulaşır.
  const panelKokeni = kokenOf(cfg.get<string>('PANEL_URL') ?? 'http://localhost:5173');
  app.enableCors((req, cb) => {
    const koken = req.headers.origin;
    const izinli = typeof koken === 'string' && origins.includes(koken);
    cb(null, { origin: izinli ? koken : false, credentials: izinli && koken === panelKokeni });
  });

  // Kapanışta bağlantı havuzunun düzgün boşalması için (DbModule.onApplicationShutdown).
  app.enableShutdownHooks();

  // API dokümanı (Swagger). Canlıda varsayılan olarak kapalı; bkz. common/http/swagger.ts.
  const uretim = cfg.get<string>('NODE_ENV') === 'production';
  const dokumanAcik = swaggerKur(app, uretim, cfg.get<string>('SWAGGER_UI') === 'true');

  const port = Number(cfg.get('PORT') ?? 3000);
  // Varsayılan yalnız bu makine: dışarıya Nginx açılır, API doğrudan erişilmez (TRUST_PROXY
  // ancak böyle güvenli). Nginx başka makinedeyse HOST=0.0.0.0 ya da iç adres yazılır.
  await app.listen(port, cfg.get<string>('HOST') || '127.0.0.1');
  new Logger('Bootstrap').log(`API ${port} portunda; izinli kökenler: ${origins.join(', ') || 'yok'}`);
  if (dokumanAcik) {
    new Logger('Bootstrap').log(`API dokümanı: http://localhost:${port}/api/dokuman`);
  }
  // NODE_ENV unutulursa sunucu sessizce geliştirme ayarlarıyla açılırdı; açılışta söylenir.
  // Panel https adresindeyse (gerçek kurulum) bu büyük ihtimalle unutulmuş canlı ayarıdır.
  const panelAdresi = cfg.get<string>('PANEL_URL') ?? '';
  if (
    cfg.get<string>('NODE_ENV') !== 'production' &&
    panelAdresi.startsWith('https://') &&
    !/^https:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(panelAdresi)
  ) {
    new Logger('Bootstrap').error(
      `PANEL_URL ${panelAdresi} (https) ama NODE_ENV=production değil: canlı sunucuda NODE_ENV=production yazın.`,
    );
  }
  if (cfg.get<string>('NODE_ENV') !== 'production') {
    new Logger('Bootstrap').warn(
      'NODE_ENV=production DEĞİL (geliştirme modu): oturum çerezi http üzerinden de gider' +
        (cfg.get<string>('LOG_RESET_LINKS') === 'true'
          ? ' ve parola sıfırlama bağlantıları bu günlüğe yazılır (LOG_RESET_LINKS=true)'
          : '') +
        (cfg.get<string>('TOTP_ENFORCE') === 'false'
          ? ' ve hassas izinlerde 2FA zorunluluğu KAPALI (TOTP_ENFORCE=false)'
          : '') +
        '. Canlı sunucuda NODE_ENV=production yazın.',
    );
  }
}

/** Adresin kökeni (şema + alan adı + port); adres bozuksa hiçbir kökenle eşleşmez. */
function kokenOf(adres: string): string | null {
  try {
    return new URL(adres).origin;
  } catch {
    return null;
  }
}

await bootstrap();
