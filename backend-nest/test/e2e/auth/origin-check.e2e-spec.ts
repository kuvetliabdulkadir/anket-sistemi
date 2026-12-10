// CSRF ek katmanı (27 Kasım): değiştiren istek izinli olmayan kökenden gelirse 403 ORIGIN_FORBIDDEN.
// Uygulama main.ts'teki gibi kurulur (ara katman rotalardan önce).
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import {
  izinliKokenler,
  kokenDenetimi,
} from '../../../src/common/http/origin-check.js';

const PANEL = 'https://anket.kurum.test';
let app: NestExpressApplication;
let sunucu: ReturnType<typeof request>;

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({ logger: false });
  app.use(cookieParser());
  app.use(
    kokenDenetimi(
      izinliKokenler((k) => ({ PANEL_URL: PANEL, FILL_URL: PANEL })[k]),
    ),
  );
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  sunucu = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
});

const giris = () =>
  sunucu
    .post('/api/auth/login')
    .send({ email: 'yok@kurum.test', password: 'YanlisParola1' });

describe('köken denetimi', () => {
  it('başka alt alan adından gelen değiştiren istek 403; uca hiç ulaşmaz', async () => {
    const r = await giris()
      .set('Origin', 'https://blog.kurum.test')
      .expect(403);
    expect(r.body).toEqual({ code: 'ORIGIN_FORBIDDEN' });
    // Origin yoksa Referer'a bakılır
    await giris().set('Referer', 'https://blog.kurum.test/sayfa').expect(403);
  });

  it('panel kökeninden ve başlıksız (tarayıcı dışı) istek uca ulaşır', async () => {
    expect((await giris().set('Origin', PANEL)).status).not.toBe(403);
    expect((await giris()).status).not.toBe(403);
  });

  it('okuma isteği denetlenmez', async () => {
    const r = await sunucu
      .get('/api/branding')
      .set('Origin', 'https://blog.kurum.test');
    expect(r.status).toBe(200);
  });
});
