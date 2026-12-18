// Şirket sistemi bağlantı testlerinin ortak kurulumu: uygulama, kiracı, yönetici/üye, olay anahtarı ve sahte ÇİP sunucusu.
// Her çalıştırmada YENİ bir kiracı açılır: önceki çalıştırmanın kişileri eşik hesabını bozmasın.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../../src/modules/auth/lib/password.js';
import { ozetle } from '../../../../../src/modules/external-api/api-keys.service.js';
import { cerez, kullaniciYaz } from '../../../../helpers/e2e.js';

const PAROLA = 'E2eParola123';
export const ek = randomBytes(4).toString('hex');
export let ADMIN = '';
export let UYE = '';
export const CIP_ANAHTARI = 'cip-test-anahtari-1234';

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let tenantId: string;
export let olayAnahtari: string;

// --- Sahte ÇİP: /api/units ve /api/people, Bearer anahtar ister ---
let cip: Server;
export let cipAdres: string;
export const tel = (i: number) =>
  `0555${ek.slice(0, 3).replace(/\D/g, '1')}${String(1000 + i).slice(-4)}`.slice(
    0,
    11,
  );
const birimler = [
  { kod: 'MRK', ad: 'Merkez Ofis', ust: '' },
  { kod: 'MGZ1', ad: 'Mağaza 1', ust: 'MRK' },
];
export type CipKisi = {
  sicil: string;
  ad: string;
  soyad: string;
  gsm: string;
  birim: { kod: string };
};
/** Sahte ÇİP'in döndürdüğü kişi listesi; testler bu nesne üzerinden değiştirir. */
export const cipVeri: { kisiler: CipKisi[] } = { kisiler: [] };

export function kisiListesi(n: number): CipKisi[] {
  return Array.from({ length: n }, (_, i) => ({
    sicil: `S${ek}${i}`,
    ad: `Kişi${i}`,
    soyad: 'Deneme',
    gsm: tel(i),
    birim: { kod: i % 2 ? 'MGZ1' : 'MRK' },
  }));
}

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export const ayar = (ustu: Record<string, unknown> = {}) => ({
  enabled: true,
  baseUrl: `${cipAdres}/api/`,
  secret: CIP_ANAHTARI,
  peoplePath: '/people',
  unitsPath: 'units',
  fields: {
    firstName: 'ad',
    lastName: 'soyad',
    phone: 'gsm',
    externalRef: 'sicil',
    unit: 'birim.kod',
    email: '',
    type: '',
  },
  unitFields: { code: 'kod', name: 'ad', parent: 'ust', type: '' },
  defaultType: 'employee',
  defaultUnitType: 'E2E Şube',
  intervalMinutes: 0,
  deactivateMissing: false,
  ...ustu,
});

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(anahtar: string): void {
  ADMIN = `e2e-src-${anahtar}-admin-${ek}@ozbag.local`;
  UYE = `e2e-src-${anahtar}-uye-${ek}@ozbag.local`;

  beforeAll(async () => {
    cip = createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${CIP_ANAHTARI}`) {
        res.writeHead(401).end();
        return;
      }
      const govde =
        req.url === '/api/units'
          ? birimler
          : req.url === '/api/people'
            ? { items: cipVeri.kisiler }
            : null;
      if (!govde) {
        res.writeHead(404).end();
        return;
      }
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify(govde));
    });
    await new Promise<void>((ok) => cip.listen(0, '127.0.0.1', ok));
    cipAdres = `http://cip.e2e.invalid:${(cip.address() as AddressInfo).port}`;
    process.env.PEOPLE_SOURCE_ALLOWED_TARGETS = `${cipAdres}=127.0.0.1`;

    const modul = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    // rawBody: olay imzası ham gövdeden doğrulanır (main.ts ile aynı)
    app = modul.createNestApplication<NestExpressApplication>({
      logger: ['error'],
      rawBody: true,
    });
    app.use(cookieParser());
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
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    const ozet = await hashPassword(PAROLA);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      tenantId = (
        await c.query(
          `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2) RETURNING id::text AS id`,
          [`E2E Kaynak ${ek}`, `e2e-src-${anahtar}-${ek}`],
        )
      ).rows[0].id;
      const admin = await kullaniciYaz(
        c,
        tenantId,
        ozet,
        ADMIN,
        'Kaynak Admin',
        true,
      );
      await kullaniciYaz(c, tenantId, ozet, UYE, 'Kaynak Üye', false);
      const tur = (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-src-sube','E2E Şube','folder') RETURNING id`,
          [tenantId],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'Kök',NULL,$3::ltree,0,NULL)`,
        [tenantId, tur, `k${ek}`],
      );
      olayAnahtari = `ank_${randomBytes(32).toString('base64url')}`;
      await c.query(
        `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by)
         VALUES ($1,'E2E ÇİP olay',$2,$3,$4,$5)`,
        [
          tenantId,
          olayAnahtari.slice(0, 8),
          ozetle(olayAnahtari),
          ['events:write'],
          admin,
        ],
      );
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  });

  afterAll(async () => {
    try {
      // Playwright aynı test veritabanını farklı bir anahtarla açar ve zamanlayıcısı bu kaynağı görür.
      if (pool && tenantId) {
        await pool.query(
          'DELETE FROM sys.integration_sources WHERE tenant_id = $1',
          [tenantId],
        );
      }
    } finally {
      await pool?.end();
      await app?.close();
      if (cip) await new Promise((ok) => cip.close(ok));
    }
  });

  beforeEach(() => app.get(LoginRateLimitGuard, { strict: false }).sifirla());
}
