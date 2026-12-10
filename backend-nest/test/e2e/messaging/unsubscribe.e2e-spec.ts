// Abonelikten çık (çok kanallı 4. adım): e-posta davetinin altındaki bağlantı. Girişsiz.
// GET hiçbir şey değiştirmez (e-posta tarayıcıları bağlantıyı kendiliğinden açar); POST izni kapatır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { UnsubscribeService } from '../../../src/modules/messaging/services/unsubscribe.service.js';

let app: NestExpressApplication;
let sunucu: ReturnType<typeof request>;
let pool: Pool;
let abonelik: UnsubscribeService;
let tenantId: string;
let kisiId: string;

const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);
/** Bağlantının son parçası (token) */
const tokenOf = (id: string) => abonelik.link(id).split('/abonelik/')[1]!;

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({ logger: false });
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
  abonelik = modul.get(UnsubscribeService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Abonelik','e2e-abonelik')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-ab','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  const birim = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,'E2E Ab Kök','E2EAB','e2e_ab_kok'::ltree,0,NULL)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  kisiId = (
    await q(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id)
       VALUES ($1,'Ece','Abone',$2) RETURNING id`,
      [tenantId, birim],
    )
  ).id;
});

afterAll(async () => {
  await pool
    ?.query(`DELETE FROM people.unit_assignments WHERE person_id = $1`, [
      kisiId,
    ])
    .catch(() => undefined);
  await pool
    ?.query(`DELETE FROM people.persons WHERE id = $1`, [kisiId])
    .catch(() => undefined);
  await pool?.end();
  await app?.close();
});

describe('abonelikten çık', () => {
  it('bağlantıyı açmak (GET) izni değiştirmez; düğme (POST) kapatır ve denetime yazar; tekrar zararsız', async () => {
    const t = tokenOf(kisiId);
    expect(abonelik.link(kisiId)).toMatch(
      /\/abonelik\/\d+\.[A-Za-z0-9_-]{43}$/,
    );

    expect((await sunucu.get(`/api/abonelik/${t}`).expect(200)).body).toEqual({
      emailOk: true,
    });
    expect(
      (await q(`SELECT email_ok FROM people.persons WHERE id=$1`, [kisiId]))
        .email_ok,
    ).toBe(true);

    expect((await sunucu.post(`/api/abonelik/${t}`).expect(200)).body).toEqual({
      emailOk: false,
    });
    expect(
      (await q(`SELECT email_ok FROM people.persons WHERE id=$1`, [kisiId]))
        .email_ok,
    ).toBe(false);
    await sunucu.post(`/api/abonelik/${t}`).expect(200);

    const kayit = await pool.query(
      `SELECT actor_id, subject_id, meta FROM audit.log
        WHERE tenant_id=$1 AND action='person.unsubscribed' AND subject_id=$2`,
      [tenantId, kisiId],
    );
    expect(kayit.rows).toEqual([
      { actor_id: null, subject_id: kisiId, meta: { channel: 'email' } },
    ]);
  });

  it('bozuk ya da başka kişiye uydurulmuş token 404; kişi bilgisi dönmez', async () => {
    const t = tokenOf(kisiId);
    const sahte = t.replace(/^\d+/, String(Number(kisiId) + 1));
    const r = await sunucu.get(`/api/abonelik/${sahte}`).expect(404);
    expect(r.body).toEqual({ code: 'UNSUBSCRIBE_INVALID' });
    await sunucu.post(`/api/abonelik/bozuk`).expect(404);
  });
});
