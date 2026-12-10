// Tekrarlayan gönderim bildirimleri (göç 073): dönem atlanınca ya da tanım duraklatılınca
// tanımlayana panel zili + e-posta; aynı olay için ikinci tur yeni bildirim üretmez.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { RecurrenceService } from '../../../src/modules/dispatch/services/recurrence.service.js';
import type { MailGonderim } from '../../../src/modules/mail/mail.types.js';
import { MailDriverBuilder } from '../../../src/modules/mail/services/mail.service.js';
import { kullaniciYaz } from '../../helpers/e2e.js';

const TANIMLAYAN = 'e2e-recn-owner@ozbag.local';

let app: NestExpressApplication;
let pool: Pool;
let tekrar: RecurrenceService;
let tenantId: string;
let sahipId: string;
let anketId: string;

/** Giden postaları kaydeden test kurucusu (gerçek SMTP'ye gidilmez). */
const kurucu = {
  giden: [] as MailGonderim[],
  kur() {
    return {
      name: 'test',
      send: async (m: MailGonderim) => {
        kurucu.giden.push(m);
        return { messageId: 'x' };
      },
    };
  },
};

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailDriverBuilder)
    .useValue(kurucu)
    .compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  await app.init();
  tekrar = modul.get(RecurrenceService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const c = await pool.connect();
  try {
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Tekrar Bildirim','e2e-recnotify')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    sahipId = await kullaniciYaz(
      c,
      tenantId,
      await hashPassword('E2eParola123'),
      TANIMLAYAN,
      'Tekrar Sahibi',
      false,
    );
    anketId = (
      await c.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Tekrar anketi',$2,'scheduled') RETURNING id`,
        [tenantId, sahipId],
      )
    ).rows[0].id;
  } finally {
    c.release();
  }
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  kurucu.giden = [];
  await pool.query(`DELETE FROM sys.notifications WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.recurrences WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`UPDATE survey.surveys SET state = 'scheduled' WHERE id = $1`, [
    anketId,
  ]);
});

/** Vadesi gelmiş tanım; `gecikmeGun` > açık gün ise dönem süresi geçmiş sayılır. */
async function tanimYaz(gecikmeGun: number): Promise<string> {
  return (
    await pool.query(
      `INSERT INTO dist.recurrences (tenant_id, survey_id, created_by, name, status, cadence,
                                     start_on, send_time, open_days, runs_done, next_run_at, template)
       VALUES ($1,$2,$3,'Aylık memnuniyet','active','monthly', current_date - 60, '09:00', 7, 1,
               now() - ($4 || ' days')::interval, '{}'::jsonb) RETURNING id`,
      [tenantId, anketId, sahipId, String(gecikmeGun)],
    )
  ).rows[0].id as string;
}

const zilKayitlari = async (tur: string) =>
  (
    await pool.query(
      `SELECT text, href, dedupe_key FROM sys.notifications WHERE tenant_id = $1 AND kind = $2`,
      [tenantId, tur],
    )
  ).rows;

describe('tekrarlama bildirimleri', () => {
  it('atlanan dönem: tanımlayana zil + e-posta; ikinci tur yenisini üretmez', async () => {
    const id = await tanimYaz(30); // süresi geçmiş dönem → missed
    expect(await tekrar.tur(new Date(), tenantId)).toBe(1);
    const zil = await zilKayitlari('recurrence_skipped');
    expect(zil).toHaveLength(1);
    expect(zil[0]).toMatchObject({
      href: `/gonderimler/tekrarlayan/${id}`,
      dedupe_key: `recurrence_skipped:${id}:2`,
    });
    expect(zil[0].text).toContain('"Aylık memnuniyet" 2. dönemi açılmadı');
    expect(zil[0].text).toContain('dönem süresi geçti');
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]!.to).toBe(TANIMLAYAN);
    expect(kurucu.giden[0]!.subject).toContain('dönem atlandı');

    // Dönem ilerledi, vadesi gelen kalmadı: yeni bildirim yok
    await tekrar.tur(new Date(), tenantId);
    expect(await zilKayitlari('recurrence_skipped')).toHaveLength(1);
    expect(kurucu.giden).toHaveLength(1);
  });

  it('anket arşivlenince tanım duraklar: tek zil + e-posta', async () => {
    const id = await tanimYaz(1);
    await pool.query(
      `UPDATE survey.surveys SET state = 'archived' WHERE id = $1`,
      [anketId],
    );
    await tekrar.tur(new Date(), tenantId);
    const zil = await zilKayitlari('recurrence_paused');
    expect(zil).toHaveLength(1);
    expect(zil[0]!.dedupe_key).toBe(`recurrence_paused:${id}:1`);
    expect(zil[0]!.text).toContain('anket silindi, arşivlendi');
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]!.subject).toContain('duraklatıldı');
    // Duraklayan tanım artık vadesi gelenlerde yok
    await tekrar.tur(new Date(), tenantId);
    expect(await zilKayitlari('recurrence_paused')).toHaveLength(1);
  });
});
