// Yönetici devri: anket ve otomatik gönderim kurallarının devri, aday listesi, pasife alma.
// Sözleşme: frontend/packages/api/src/managers.ts (transfer, transferTargets, deactivate transferTo)
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

// E-postalar başka test dosyasıyla çakışmamalı: aynı e-posta iki kurumda olursa giriş reddedilir.
const ADMIN = 'e2e-devir-admin@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK = 'e2e_devir_kok';
const ALT = 'e2e_devir_kok.alt';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
/** Kullanıcı kimlikleri */
const k: Record<
  'admin' | 'kaynak' | 'genis' | 'dar' | 'izinsiz' | 'bekleyen',
  string
> = {
  admin: '',
  kaynak: '',
  genis: '',
  dar: '',
  izinsiz: '',
  bekleyen: '',
};

async function giris(): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email: ADMIN, password: PAROLA })
    .expect(200);
  return cerez(res);
}

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  const modul = e2e.modul;
  app = e2e.app;
  sunucu = e2e.sunucu;
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await temizle();
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await temizle();
  // Her test kaynağın aktif olduğu yerden başlar
  await pool.query(
    `UPDATE iam.users SET status='active', deactivated_at=NULL WHERE id = ANY($1::bigint[])`,
    [[k.kaynak, k.genis, k.dar]],
  );
});

async function temizle(): Promise<void> {
  if (!tenantId) return;
  await pool.query('DELETE FROM dist.automation_rules WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM survey.surveys WHERE tenant_id = $1', [
    tenantId,
  ]);
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Anket Devri','e2e-manager-transfer')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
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
    const tur = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-dv-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const birim = async (
      ad: string,
      kod: string,
      yol: string,
      derinlik: number,
      ust: string | null,
    ) =>
      (
        await c.query(
          `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
           VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId, tur, ad, kod, yol, derinlik, ust],
        )
      ).rows[0].id as string;
    const kokId = await birim('E2E Kök', 'E2EDVKOK', KOK, 0, null);
    const altId = await birim('E2E Alt', 'E2EDVALT', ALT, 1, kokId);

    k.admin = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'E2E Devir Admini',
      true,
    );
    const atama = async (
      userId: string,
      rolId: string,
      unitId: string,
      yol: string,
    ) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, unitId, yol, k.admin],
      );
    };
    const anketRol = await rolYaz(c, tenantId, 'E2E Devir Anket', [
      'survey.create',
    ]);
    const raporRol = await rolYaz(c, tenantId, 'E2E Devir Rapor', [
      'report.view',
    ]);
    k.kaynak = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      'e2e-devir-kaynak@ozbag.local',
      'E2E Ayşe Kaynak',
      false,
    );
    k.genis = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      'e2e-devir-genis@ozbag.local',
      'E2E Bora Geniş',
      false,
    );
    k.dar = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      'e2e-devir-dar@ozbag.local',
      'E2E Can Dar',
      false,
    );
    k.izinsiz = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      'e2e-devir-izinsiz@ozbag.local',
      'E2E Deniz İzinsiz',
      false,
    );
    k.bekleyen = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      'e2e-devir-bekleyen@ozbag.local',
      'E2E Ece Bekleyen',
      false,
    );
    await atama(k.kaynak, anketRol, kokId, KOK);
    await atama(k.genis, anketRol, kokId, KOK);
    await atama(k.dar, anketRol, altId, ALT);
    await atama(k.izinsiz, raporRol, kokId, KOK);
    await atama(k.bekleyen, anketRol, kokId, KOK);
    // Davet edildi, parolasını kurmadı: aday değil
    await c.query('UPDATE iam.users SET password = NULL WHERE id = $1', [
      k.bekleyen,
    ]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Kaynağa iki anket: biri taslak, biri yayında. Bir de silinmiş (devredilmez). */
async function anketKur(): Promise<void> {
  await pool.query(
    `INSERT INTO survey.surveys (tenant_id, owner_id, title, state, deleted_at) VALUES
       ($1,$2,'E2E Taslak','draft',NULL), ($1,$2,'E2E Yayında','live',NULL), ($1,$2,'E2E Silinmiş','draft',now())`,
    [tenantId, k.kaynak],
  );
}

const sahipler = async () =>
  (
    await pool.query(
      'SELECT title, owner_id::text AS owner FROM survey.surveys WHERE tenant_id=$1 ORDER BY title',
      [tenantId],
    )
  ).rows;

describe('yönetici anket devri', () => {
  it('detay anket sayısını gösterir (silinmiş sayılmaz)', async () => {
    await anketKur();
    const oturum = await giris();
    const d = await sunucu
      .get(`/api/managers/${k.kaynak}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(d.body.surveys).toEqual({ total: 2, active: 1 });
    // Geçmiş boş beklenmez: işlem günlüğü silinemez, önceki çalıştırmaların devirleri kalır
    expect(Array.isArray(d.body.transfers)).toBe(true);
  });

  it('adaylar: anket izni olan aktif yöneticiler; kapsamı dar olan işaretli', async () => {
    const oturum = await giris();
    const res = await sunucu
      .get(`/api/managers/${k.kaynak}/transfer-targets`)
      .set('Cookie', oturum)
      .expect(200);
    // Kendisi, izni olmayan ve parolasını kurmamış kişi listede yok; süper yönetici hiçbir zaman dar değil
    expect(res.body).toEqual([
      { id: k.genis, name: 'E2E Bora Geniş', narrower: false },
      { id: k.dar, name: 'E2E Can Dar', narrower: true },
      { id: k.admin, name: 'E2E Devir Admini', narrower: false },
    ]);
  });

  it('devir: silinmemiş anketler geçer; iki tarafın geçmişinde ve günlükte görünür', async () => {
    await anketKur();
    const oturum = await giris();
    const res = await sunucu
      .post(`/api/managers/${k.kaynak}/transfer`)
      .set('Cookie', oturum)
      .send({ toId: k.genis })
      .expect(200);
    expect(res.body).toEqual({ count: 2 });
    expect(await sahipler()).toEqual([
      { title: 'E2E Silinmiş', owner: k.kaynak },
      { title: 'E2E Taslak', owner: k.genis },
      { title: 'E2E Yayında', owner: k.genis },
    ]);
    const kaynak = await sunucu
      .get(`/api/managers/${k.kaynak}`)
      .set('Cookie', oturum)
      .expect(200);
    const genis = await sunucu
      .get(`/api/managers/${k.genis}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(kaynak.body.surveys.total).toBe(0);
    expect(genis.body.surveys.total).toBeGreaterThanOrEqual(2);
    const kayit = {
      at: expect.any(String),
      from: 'E2E Ayşe Kaynak',
      to: 'E2E Bora Geniş',
      count: 2,
    };
    expect(kaynak.body.transfers[0]).toEqual(kayit);
    expect(genis.body.transfers[0]).toEqual(kayit);
  });

  it('devir: anketin otomatik gönderim kuralları da yeni sahibe geçer', async () => {
    await anketKur();
    const anket = (
      await pool.query(
        `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='E2E Yayında'`,
        [tenantId],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO dist.automation_rules (tenant_id, owner_id, survey_id, name, status, event_type, config)
       VALUES ($1,$2,$3,'Devir kuralı','active','sale','{}')`,
      [tenantId, k.kaynak, anket],
    );
    const oturum = await giris();
    await sunucu
      .post(`/api/managers/${k.kaynak}/transfer`)
      .set('Cookie', oturum)
      .send({ toId: k.genis })
      .expect(200);
    const kural = await pool.query(
      `SELECT owner_id::text AS owner FROM dist.automation_rules WHERE survey_id=$1`,
      [anket],
    );
    expect(kural.rows).toEqual([{ owner: k.genis }]);
  });

  it('listede olmayana devredilemez: izinsiz, bekleyen, kendisi → 404', async () => {
    await anketKur();
    const oturum = await giris();
    for (const toId of [k.izinsiz, k.bekleyen, k.kaynak, '999999999']) {
      await sunucu
        .post(`/api/managers/${k.kaynak}/transfer`)
        .set('Cookie', oturum)
        .send({ toId })
        .expect(404);
    }
    expect((await sahipler()).every((s) => s.owner === k.kaynak)).toBe(true);
  });

  it('anketi olan yönetici devretmeden pasife alınamaz: 409 HAS_SURVEYS + sayı', async () => {
    await anketKur();
    const oturum = await giris();
    const red = await sunucu
      .post(`/api/managers/${k.kaynak}/deactivate`)
      .set('Cookie', oturum)
      .send({})
      .expect(409);
    expect(red.body).toEqual({ code: 'HAS_SURVEYS', fields: { count: '2' } });
    // Geçersiz devralan da aynı yanıtı alır
    await sunucu
      .post(`/api/managers/${k.kaynak}/deactivate`)
      .set('Cookie', oturum)
      .send({ transferTo: k.izinsiz })
      .expect(409);
    const d = await sunucu
      .get(`/api/managers/${k.kaynak}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(d.body.status).toBe('active');
  });

  it('devralan seçilince anketler aynı işlemde geçer ve kişi pasife alınır', async () => {
    await anketKur();
    const oturum = await giris();
    await sunucu
      .post(`/api/managers/${k.kaynak}/deactivate`)
      .set('Cookie', oturum)
      .send({ transferTo: k.dar })
      .expect(204);
    const d = await sunucu
      .get(`/api/managers/${k.kaynak}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(d.body.status).toBe('inactive');
    expect(d.body.surveys.total).toBe(0);
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_id=$2 ORDER BY id DESC LIMIT 2`,
      [tenantId, k.kaynak],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'manager.deactivate',
      'manager.surveysTransfer',
    ]);
  });

  it('anketi olmayan yönetici doğrudan pasife alınır (gövdesiz istek de geçer)', async () => {
    const oturum = await giris();
    await sunucu
      .post(`/api/managers/${k.genis}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
  });
});
