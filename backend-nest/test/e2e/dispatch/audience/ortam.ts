// Kitle e2e dosyalarının ortak kurulumu.
// Sözleşme: frontend/packages/api/src/dispatchWizard.ts (scope, people, preview)
//
// Kurulum: KÖK birimi altında ALT ve BAYİ (bayi türü); kapsam dışında DIŞ. Yönetici yalnız KÖK alt ağacını görür.
//   a: KÖK, çalışan, telefonlu      b: ALT, çalışan, telefonsuz     c: ALT, çalışan, SMS izni yok
//   d: BAYİ, müşteri                e: BAYİ, paydaş                 f: DIŞ, çalışan (kapsam dışı)
//   g: KÖK, pasif
// Dosyalar paralel koşar; her dosya ortamiKur(anahtar) ile kendi kurumunu ve e-postalarını kurar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
export let YONETICI: string;
export let IZINSIZ: string;
let KOK: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export const birim: Record<'kok' | 'alt' | 'bayi' | 'dis', string> = {
  kok: '',
  alt: '',
  bayi: '',
  dis: '',
};
export const kisi: Record<'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g', string> = {
  a: '',
  b: '',
  c: '',
  d: '',
  e: '',
  f: '',
  g: '',
};
export let statikGrup: string;
export let dinamikGrup: string;
export let oturum: string;

export const BOS = {
  people: [] as string[],
  groups: [] as string[],
  units: [] as string[],
  withChildren: true,
  dealers: [] as string[],
  dealerMode: 'customers' as 'customers' | 'employees',
  everyone: false,
  types: [] as string[],
  excludePeople: [] as string[],
  excludeGroups: [] as string[],
};

export function ortamiKur(anahtar: string): void {
  YONETICI = `e2e-aud-${anahtar}-manager@ozbag.local`;
  IZINSIZ = `e2e-aud-${anahtar}-noperm@ozbag.local`;
  KOK = `e2e_aud_${anahtar.replace(/-/g, '_')}_kok`;

  beforeAll(async () => {
    const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
    const modul = e2e.modul;
    app = e2e.app;
    sunucu = e2e.sunucu;
    hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur(anahtar);
  });

  afterAll(async () => {
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    hizSiniri.sifirla();
    oturum = await giris(YONETICI);
  });
}

export async function giris(email: string): Promise<string> {
  return cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );
}

async function veriKur(anahtar: string): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kitle',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-audience-${anahtar}`],
      )
    ).rows[0].id;
    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }
    const tur = async (code: string, bayi: boolean) =>
      (
        await c.query(
          `INSERT INTO org.unit_types (tenant_id, code, name, icon, is_dealer) VALUES ($1,$2,$2,'folder',$3)
           ON CONFLICT (tenant_id, code) DO UPDATE SET is_dealer = EXCLUDED.is_dealer RETURNING id`,
          [tenantId, code, bayi],
        )
      ).rows[0].id as string;
    const dept = await tur('e2e-aud-dept', false);
    const bayiTur = await tur('e2e-aud-bayi', true);
    const birimKur = async (
      ad: string,
      kod: string,
      yol: string,
      turId: string,
      ust: string | null,
    ) =>
      (
        await c.query(
          `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
           VALUES ($1,$2,$3,$4,$5::ltree,nlevel($5::ltree)-1,$6)
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId, turId, ad, kod, yol, ust],
        )
      ).rows[0].id as string;
    birim.kok = await birimKur('Kitle Kök', 'E2EAKOK', KOK, dept, null);
    birim.alt = await birimKur(
      'Kitle Alt',
      'E2EAALT',
      `${KOK}.alt`,
      dept,
      birim.kok,
    );
    birim.bayi = await birimKur(
      'Kitle Bayi',
      'E2EABAYI',
      `${KOK}.bayi`,
      bayiTur,
      birim.kok,
    );
    birim.dis = await birimKur(
      'Kitle Dış',
      'E2EADIS',
      `${KOK}_dis`,
      dept,
      null,
    );

    // Kişiler her çalıştırmada baştan
    await c.query(
      `DELETE FROM people.group_members WHERE group_id IN (SELECT id FROM people.groups WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(`DELETE FROM people.groups WHERE tenant_id=$1`, [tenantId]);
    await c.query(
      `DELETE FROM people.person_roles WHERE person_id IN (SELECT id FROM people.persons WHERE tenant_id=$1)`,
      [tenantId],
    );
    await c.query(`DELETE FROM people.persons WHERE tenant_id=$1`, [tenantId]);
    const rol = async (code: string) =>
      (
        await c.query(
          `SELECT id FROM people.roles WHERE tenant_id=$1 AND code=$2`,
          [tenantId, code],
        )
      ).rows[0].id;
    const kisiKur = async (
      ad: string,
      b: string,
      r: string,
      o: { tel?: boolean; sms?: boolean; pasif?: boolean } = {},
    ) => {
      const id = (
        await c.query(
          `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_bidx, phone_last4, sms_ok, status, deactivated_at)
           VALUES ($1,$2,'Kitle',$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            tenantId,
            ad,
            b,
            o.tel === false ? null : Buffer.from(`aud-${ad}`),
            o.tel === false ? null : '0000',
            o.sms ?? true,
            o.pasif ? 'passive' : 'active',
            o.pasif ? new Date() : null,
          ],
        )
      ).rows[0].id as string;
      await c.query(
        `INSERT INTO people.person_roles (person_id, role_id) VALUES ($1,$2)`,
        [id, await rol(r)],
      );
      return id;
    };
    kisi.a = await kisiKur('Ali', birim.kok, 'employee');
    kisi.b = await kisiKur('Banu', birim.alt, 'employee', { tel: false });
    kisi.c = await kisiKur('Cem', birim.alt, 'employee', { sms: false });
    kisi.d = await kisiKur('Deniz', birim.bayi, 'customer');
    kisi.e = await kisiKur('Ece', birim.bayi, 'stakeholder');
    kisi.f = await kisiKur('Fırat', birim.dis, 'employee');
    kisi.g = await kisiKur('Gül', birim.kok, 'employee', { pasif: true });

    statikGrup = (
      await c.query(
        `INSERT INTO people.groups (tenant_id, name) VALUES ($1,'Kitle Statik') RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO people.group_members (group_id, person_id) VALUES ($1,$2),($1,$3)`,
      [statikGrup, kisi.a, kisi.f],
    );
    dinamikGrup = (
      await c.query(
        `INSERT INTO people.groups (tenant_id, name, is_dynamic, rule) VALUES ($1,'Kitle Dinamik',true,$2) RETURNING id`,
        [
          tenantId,
          JSON.stringify({
            all: [{ field: 'unit', op: 'under', value: birim.alt }],
          }),
        ],
      )
    ).rows[0].id;

    const ozet = await hashPassword(PAROLA);
    const yonetici = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YONETICI,
      'Kitle Yöneticisi',
      false,
    );
    const izinsiz = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      IZINSIZ,
      'Kitle İzinsiz',
      false,
    );
    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$1)`,
        [userId, rolId, birim.kok, KOK],
      );
    };
    await atama(
      yonetici,
      await rolYaz(c, tenantId, 'E2E Kitle Gönderen', ['dispatch.send']),
    );
    await atama(
      izinsiz,
      await rolYaz(c, tenantId, 'E2E Kitle Rehber', ['people.manage']),
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Önizleme isteği; dönen kişi kimlikleri yerine toplam ve listeyle bakılır. */
export async function onizle(spec: Partial<typeof BOS>) {
  const res = await sunucu
    .post('/api/audience/preview')
    .set('Cookie', oturum)
    .send({ spec: { ...BOS, ...spec }, channels: ['sms'] })
    .expect(200);
  return res.body;
}
