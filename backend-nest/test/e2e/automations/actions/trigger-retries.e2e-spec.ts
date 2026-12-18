// Tetikleyici kalıcı yeniden deneme döngüsü: ActionTriggerService.tekrarTuru doğrudan, gerçek veriyle.
// Taklit yok: hata yolu için bozuk context ({}), başarı yolu için anonim bağlam (afterSubmit null döner).
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import {
  ActionTriggerService,
  tetikKaydi,
} from '../../../../src/modules/automations/services/action-trigger.service.js';
import { TEKRAR_SINIRI } from '../../../../src/modules/automations/repositories/action-rules.repository.js';
import { kullaniciYaz } from '../../../helpers/e2e.js';

let app: NestExpressApplication;
let pool: Pool;
let servis: ActionTriggerService;
let tenantId: string;
let dalgaId: string;
let anketId: string;
let birimId: string;
let sayac = 0;

const q = async (s: string, p: unknown[] = []) =>
  (await pool.query(s, p)).rows[0];

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  await app.init();
  servis = modul.get(ActionTriggerService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await kur();
});

afterAll(async () => {
  await temizle();
  await pool?.end();
  await app?.close();
});

async function temizle() {
  const w = `SELECT id FROM dist.waves WHERE tenant_id=$1`;
  await pool.query('DELETE FROM act.trigger_retries WHERE tenant_id=$1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM act.actions WHERE tenant_id=$1', [tenantId]);
  await pool.query(
    "DELETE FROM sys.settings WHERE tenant_id=$1 AND key='actions.auto'",
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query('DELETE FROM dist.waves WHERE tenant_id=$1', [tenantId]);
  await pool.query('DELETE FROM people.persons WHERE tenant_id=$1', [tenantId]);
}

async function kur() {
  tenantId = (
    await q(
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Tetikleyici Tekrar','e2e-trigger-retries')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
  ).id;
  await temizle();
  const c = await pool.connect();
  let sahip: string;
  try {
    sahip = await kullaniciYaz(
      c,
      tenantId,
      await hashPassword('E2eParola123'),
      'e2e-tetik-tekrar@ozbag.local',
      'Sahip',
      true,
    );
  } finally {
    c.release();
  }
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-tetik','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  birimId = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
       VALUES ($1,$2,'E2E Tetik','E2ETETIK','e2e_tetik',0)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  await pool.query(
    `UPDATE survey.surveys SET deleted_at = now() WHERE tenant_id=$1 AND deleted_at IS NULL`,
    [tenantId],
  );
  anketId = (
    await q(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Tetik tekrar',$2,'live') RETURNING id`,
      [tenantId, sahip],
    )
  ).id;
  const surum = (
    await q(
      `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
      [anketId],
    )
  ).id;
  dalgaId = (
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state, opens_at, closes_at, created_by)
       VALUES ($1,$2,$3,'Dalga','named',5,'sending', now() - interval '1 day', now() + interval '7 days', $4) RETURNING id`,
      [tenantId, anketId, surum, sahip],
    )
  ).id;
}

/** Yeni davet + trigger_retries satırı; next_try_at geçmişte */
async function satirKur(
  context: unknown,
  attempts: number,
  lastError: string | null = null,
): Promise<string> {
  const i = ++sayac;
  const kisi = (
    await q(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,$2,'Kişi',$3) RETURNING id`,
      [tenantId, `Tekrar${i}`, birimId],
    )
  ).id;
  const davet = (
    await q(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
       VALUES ($1,$2,$3,$4,'e2e_tetik'::ltree,'customer') RETURNING id`,
      [dalgaId, kisi, Buffer.from(`tetik-tekrar-${dalgaId}-${i}`), birimId],
    )
  ).id;
  await pool.query(
    `INSERT INTO act.trigger_retries (invitation_id, tenant_id, context, attempts, last_error, next_try_at)
     VALUES ($1,$2,$3::jsonb,$4,$5, now() - interval '1 minute')`,
    [davet, tenantId, JSON.stringify(context), attempts, lastError],
  );
  return davet as string;
}

const satir = async (davet: string) =>
  (await q(
    `SELECT attempts, last_error, EXTRACT(EPOCH FROM (next_try_at - now())) AS bekle
         FROM act.trigger_retries WHERE invitation_id=$1`,
    [davet],
  )) as
    { attempts: number; last_error: string | null; bekle: string } | undefined;

describe('tetikleyici yeniden deneme turu', () => {
  it('hata: satır durur, sayaç 1 olur, hata yazılır, sonraki deneme gelecekte (1 dk)', async () => {
    const davet = await satirKur({}, 0);
    const biten = await servis.tekrarTuru(tenantId);
    expect(biten).toBe(0);
    const s = await satir(davet);
    expect(s?.attempts).toBe(1);
    expect(s?.last_error).toBeTruthy();
    // attempts=0 → 2^0 = 1 dk
    expect(Number(s?.bekle)).toBeGreaterThan(0);
    expect(Number(s?.bekle)).toBeLessThanOrEqual(2 * 60);
  });

  it('katlanan bekleme: eski sayaç 3 iken 2^3 = 8 dk (±1 dk)', async () => {
    const davet = await satirKur({}, 3);
    await servis.tekrarTuru(tenantId);
    const s = await satir(davet);
    expect(s?.attempts).toBe(4);
    expect(Number(s?.bekle)).toBeGreaterThan(7 * 60);
    expect(Number(s?.bekle)).toBeLessThan(9 * 60);
  });

  it('sınır: deneme hakkı bitmiş satıra dokunulmaz', async () => {
    const davet = await satirKur({}, TEKRAR_SINIRI, 'eski hata');
    await servis.tekrarTuru(tenantId);
    const s = await satir(davet);
    expect(s?.attempts).toBe(TEKRAR_SINIRI);
    expect(s?.last_error).toBe('eski hata');
  });

  it('başarı: geçerli bağlam (anonim → iş yok) satırı siler ve 1 döner', async () => {
    const davet = await satirKur(
      {
        c: {
          tenantId,
          surveyId: '1',
          waveId: dalgaId,
          personId: '1',
          invitationId: '1',
          privacyMode: 'anonymous',
          unitId: birimId,
          unitPath: 'e2e_tetik',
        },
        answers: {},
        types: {},
      },
      2,
      'önceki hata',
    );
    const biten = await servis.tekrarTuru(tenantId);
    expect(biten).toBe(1);
    expect(await satir(davet)).toBeUndefined();
  });

  // Gerçek aksiyon açılışı: isimli bağlam + kuralsız otomatik mod (sys.settings actions.auto), düşük puanlı NPS cevabı
  async function isimliDavet(): Promise<{
    davet: string;
    kayit: ReturnType<typeof tetikKaydi>;
  }> {
    const i = ++sayac;
    const kisi = (
      await q(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,$2,'Kişi',$3) RETURNING id`,
        [tenantId, `Isimli${i}`, birimId],
      )
    ).id;
    const davet = (
      await q(
        `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
         VALUES ($1,$2,$3,$4,'e2e_tetik'::ltree,'customer') RETURNING id`,
        [dalgaId, kisi, Buffer.from(`tetik-tekrar-${dalgaId}-${i}`), birimId],
      )
    ).id as string;
    const kayit = tetikKaydi(
      {
        tenantId,
        surveyId: anketId,
        waveId: dalgaId,
        personId: kisi,
        invitationId: davet,
        privacyMode: 'named',
        unitId: birimId,
        unitPath: 'e2e_tetik',
      },
      { q1: 2 },
      new Map([['q1', 'nps']]),
    );
    return { davet, kayit };
  }
  const satirYaz = (davet: string, kayit: unknown) =>
    pool.query(
      `INSERT INTO act.trigger_retries (invitation_id, tenant_id, context, attempts, next_try_at)
       VALUES ($1,$2,$3::jsonb,0, now() - interval '1 minute')`,
      [davet, tenantId, JSON.stringify(kayit)],
    );
  const aksiyonSayisi = async (davet: string) =>
    Number(
      (
        await q(
          'SELECT count(*) AS n FROM act.actions WHERE source_invitation_id=$1',
          [davet],
        )
      ).n,
    );

  it('isimli cevap: otomatik mod düşük puanda tam 1 aksiyon açar, satır silinir', async () => {
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1,'actions.auto','{"enabled":true,"threshold":6,"minN":10}'::jsonb)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId],
    );
    const { davet, kayit } = await isimliDavet();
    await satirYaz(davet, kayit);
    const biten = await servis.tekrarTuru(tenantId);
    expect(biten).toBe(1);
    expect(await aksiyonSayisi(davet)).toBe(1);
    expect(await satir(davet)).toBeUndefined();
  });

  it('mükerrer yok: aynı bağlam yeniden çalışınca aksiyon sayısı 1 kalır (tekil indeks), satır yine silinir', async () => {
    const { davet, kayit } = await isimliDavet();
    await satirYaz(davet, kayit);
    expect(await servis.tekrarTuru(tenantId)).toBe(1);
    expect(await aksiyonSayisi(davet)).toBe(1);
    // aksiyonAcOtomatik ON CONFLICT DO NOTHING → null döner, hata sayılmaz → satır hatasız kapanır
    await satirYaz(davet, kayit);
    expect(await servis.tekrarTuru(tenantId)).toBe(1);
    expect(await aksiyonSayisi(davet)).toBe(1);
    expect(await satir(davet)).toBeUndefined();
  });
});
