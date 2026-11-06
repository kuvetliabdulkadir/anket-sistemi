// Uygulama açılışı: güvenlik başlıkları, çerez okuma, CORS, /api öneki ve DTO doğrulama.
// Panel ve anket ayrı alan adlarında (Karar 13), bu yüzden CORS listesi ortamdan okunur.
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const cfg = app.get(ConfigService);

  // Güvenlik başlıkları. CSP burada kapalı: panel ve anket statiklerini Nginx servis ediyor,
  // politikayı orada tanımlamak doğru yer (Faz 7).
  app.use(helmet({ contentSecurityPolicy: false }));

  // Oturum çerezini okumak için gerekli (httpOnly çerez + iam.sessions, B4).
  app.use(cookieParser());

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
  if (cfg.get('TRUST_PROXY') === 'true') app.set('trust proxy', true);

  // Virgülle ayrılmış köken listesi. credentials: true → çerez yalnız bu kökenlere gider.
  const origins = (cfg.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins, credentials: true });

  // Kapanışta bağlantı havuzunun düzgün boşalması için (DbModule.onApplicationShutdown).
  app.enableShutdownHooks();

  const port = Number(cfg.get('PORT') ?? 3000);
  await app.listen(port);
  new Logger('Bootstrap').log(`API ${port} portunda; izinli kökenler: ${origins.join(', ') || 'yok'}`);
}

await bootstrap();
