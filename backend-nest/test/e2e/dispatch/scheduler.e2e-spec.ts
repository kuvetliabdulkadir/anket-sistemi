// Zamanlayıcının uçtan uca testleri (Faz 3 / Adım 3.3).
// Saat dışarıdan verilir: tick(simdi, kurum). SMS sürücüsü yerine sayan test sürücüsü.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import {
  SMS_DRIVER,
  type SmsGonderim,
} from '../../../src/modules/messaging/messaging.types.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';
import { SchedulerService } from '../../../src/modules/scheduler/services/scheduler.service.js';

const surucu = {
  name: 'test',
  giden: [] as SmsGonderim[],
  async send(m: SmsGonderim) {
    this.giden.push(m);
    return { providerMsgId: `t-${this.giden.length}`, segments: 1 };
  },
};

const GUN = 86_400_000;
const T0 = new Date('2026-12-01T09:00:00Z'); // gönderimin başlangıcı

let pool: Pool;
let zaman: SchedulerService;
let crypto: PeopleCryptoService;
let tenantId: string;
let birimId: string;
let kullaniciId: string;
let surumId: string;
let tel = 0;

const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_DRIVER)
    .useValue(surucu)
    .compile();
  zaman = modul.get(SchedulerService);
  crypto = modul.get(PeopleCryptoService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Zamanlayıcı','e2e-scheduler')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-zmn','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  birimId = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,'E2E Zmn Kök','E2EZMN','e2e_zmn_kok'::ltree,0,NULL)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  kullaniciId =
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='zaman@e2e.local'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'Zaman','zaman@e2e.local','x') RETURNING id`,
        [tenantId],
      )
    ).id;
});

afterAll(async () => {
  await pool?.end();
});

beforeEach(async () => {
  surucu.giden = [];
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  await pool.query(
    `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM survey.versions WHERE survey_id IN (SELECT id FROM survey.surveys WHERE tenant_id=$1)`,
    [tenantId],
  );
  await pool.query(`DELETE FROM survey.surveys WHERE tenant_id = $1`, [
    tenantId,
  ]);
  const anket = (
    await q(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'E2E Zmn',$2,'scheduled') RETURNING id`,
      [tenantId, kullaniciId],
    )
  ).id;
  surumId = (
    await q(
      `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
      [anket],
    )
  ).id;
});

const anketDurumu = async () =>
  (await q(`SELECT state FROM survey.surveys WHERE tenant_id=$1`, [tenantId]))
    .state as string;

/** Planlı gönderim + `kisi` davetli (biri telefonsuz olabilir). */
async function dalgaKur(
  o: {
    gizlilik?: string;
    kisi?: number;
    telefonsuz?: number;
    bitis?: Date;
  } = {},
) {
  const anket = (
    await q(`SELECT survey_id FROM survey.versions WHERE id=$1`, [surumId])
  ).survey_id;
  const dalga = (
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, opens_at, closes_at,
                               reminder_every_days, reminder_max, created_by)
       VALUES ($1,$2,$3,'E2E Zmn',$4,$5,$6,3,2,$7) RETURNING id`,
      [
        tenantId,
        anket,
        surumId,
        o.gizlilik ?? 'named',
        T0,
        o.bitis ?? new Date(T0.getTime() + 14 * GUN),
        kullaniciId,
      ],
    )
  ).id as string;
  const davetler: string[] = [];
  const toplam = (o.kisi ?? 2) + (o.telefonsuz ?? 0);
  for (let i = 0; i < toplam; i++) {
    const telefon =
      i < (o.kisi ?? 2) ? `+90555123${String(++tel).padStart(4, '0')}` : null;
    const kisi = (
      await q(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4)
         VALUES ($1,'Kişi',$2,$3,$4,$5,$6) RETURNING id`,
        [
          tenantId,
          `No${i}`,
          birimId,
          telefon && crypto.encryptPhone(telefon),
          telefon && crypto.phoneIndex(telefon),
          telefon?.slice(-4) ?? null,
        ],
      )
    ).id;
    davetler.push(
      (
        await q(
          `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
           VALUES ($1,$2,$3,$4,'e2e_zmn_kok'::ltree,'employee') RETURNING id`,
          [dalga, kisi, Buffer.from(`zmn-${dalga}-${i}`), birimId],
        )
      ).id,
    );
  }
  return { dalga, davetler };
}

const sonra = (gun: number) => new Date(T0.getTime() + gun * GUN);
const dalgaDurumu = async (id: string) =>
  (await q(`SELECT state FROM dist.waves WHERE id=$1`, [id])).state;

describe('zamanlayıcı', () => {
  it('başlama saatinden önce hiçbir şey olmaz', async () => {
    const { dalga } = await dalgaKur();
    expect(
      await zaman.tick(new Date(T0.getTime() - 60_000), tenantId),
    ).toMatchObject({ started: 0, sent: 0 });
    expect(await dalgaDurumu(dalga)).toBe('scheduled');
  });

  it('saati gelince gönderim başlar, anket aktif olur, telefonu olanlara SMS gider', async () => {
    const { dalga } = await dalgaKur({ kisi: 2, telefonsuz: 1 });
    expect(await zaman.tick(T0, tenantId)).toMatchObject({
      started: 1,
      sent: 2,
    });
    expect(await dalgaDurumu(dalga)).toBe('sending');
    expect(await anketDurumu()).toBe('live');
    expect(surucu.giden).toHaveLength(2);
  });

  it('iki zamanlayıcı aynı anda çalışınca gönderim bir kez başlar, SMS bir kez gider', async () => {
    await dalgaKur({ kisi: 4 });
    const [a, b] = await Promise.all([
      zaman.tick(T0, tenantId),
      zaman.tick(T0, tenantId),
    ]);
    expect(a.started + b.started).toBe(1);
    expect(surucu.giden).toHaveLength(4);
  });

  it('hatırlatma 3 günde bir, en çok 2; dolduran kişiye gitmez', async () => {
    const { davetler } = await dalgaKur({ kisi: 2 });
    await zaman.tick(T0, tenantId);
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE id=$1`,
      [davetler[0]],
    );
    surucu.giden = [];

    expect((await zaman.tick(sonra(2.9), tenantId)).reminders).toBe(0);
    expect((await zaman.tick(sonra(3), tenantId)).reminders).toBe(1);
    expect((await zaman.tick(sonra(3.5), tenantId)).reminders).toBe(0); // aynı tur tekrar gitmez
    expect((await zaman.tick(sonra(6), tenantId)).reminders).toBe(1);
    expect((await zaman.tick(sonra(9), tenantId)).reminders).toBe(0); // en çok 2
    expect(surucu.giden).toHaveLength(2); // her turda yalnız doldurmayan kişi

    const r = await q(
      `SELECT reminders_sent FROM dist.invitations WHERE id=$1`,
      [davetler[1]],
    );
    expect(r.reminders_sent).toBe(2);
  });

  it('sunucu kapalı kaldıysa kaçan turlar topluca gitmez', async () => {
    await dalgaKur({ kisi: 1 });
    await zaman.tick(T0, tenantId);
    expect((await zaman.tick(sonra(7), tenantId)).reminders).toBe(1);
    expect((await zaman.tick(sonra(7.01), tenantId)).reminders).toBe(0);
  });

  it('"Şimdi hatırlat" hak sayar', async () => {
    const { dalga } = await dalgaKur({ kisi: 1 });
    await zaman.tick(T0, tenantId);
    await pool.query(
      `INSERT INTO dist.wave_reminders (wave_id, kind, recipient_ct, sent_at) VALUES ($1,'manual',1,$2)`,
      [dalga, sonra(1)],
    );
    // Elle gönderilen, sıradaki turun (3. gün) yerine geçer: hemen ardından bir daha gitmez.
    expect((await zaman.tick(sonra(3), tenantId)).reminders).toBe(0);
    expect((await zaman.tick(sonra(6), tenantId)).reminders).toBe(1);
    expect((await zaman.tick(sonra(9), tenantId)).reminders).toBe(0); // 1 elle + 1 otomatik = en çok 2
  });

  it('anonim gönderimde hatırlatma yok (K6)', async () => {
    await dalgaKur({ gizlilik: 'anonymous', kisi: 1 });
    await zaman.tick(T0, tenantId);
    expect((await zaman.tick(sonra(3), tenantId)).reminders).toBe(0);
  });

  it('son gün geçince gönderim biter, doldurmayan davet süresi doldu olur, anket biter', async () => {
    const { dalga, davetler } = await dalgaKur({ kisi: 2, bitis: sonra(5) });
    await zaman.tick(T0, tenantId);
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE id=$1`,
      [davetler[0]],
    );
    // Kuyrukta bekleyen bir mesaj da silinmeli
    await pool.query(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, next_attempt_at)
       VALUES ($1,'reminder','sms','\\x01',$3, $2)`,
      [davetler[1], sonra(30), `zmn-bekleyen-${davetler[1]}`],
    );

    expect((await zaman.tick(sonra(5), tenantId)).closed).toBe(1);
    expect(await dalgaDurumu(dalga)).toBe('completed');
    expect(await anketDurumu()).toBe('closed');
    const d = await pool.query(
      `SELECT progress_state FROM dist.invitations WHERE wave_id=$1 ORDER BY id`,
      [dalga],
    );
    expect(d.rows.map((r) => r.progress_state)).toEqual([
      'completed',
      'expired',
    ]);
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM dist.messages WHERE invitation_id=$1 AND state='queued'`,
          [davetler[1]],
        )
      ).n,
    ).toBe(0);
  });

  it('zil: gönderim tamamlanınca ve sonuçlar hazır olunca gönderimi oluşturana bir kez', async () => {
    const { dalga } = await dalgaKur({ kisi: 2, bitis: sonra(5) });
    const zil = () =>
      pool
        .query(
          `SELECT kind, text, href FROM sys.notifications WHERE dedupe_key LIKE $1 ORDER BY id`,
          [`%:${dalga}`],
        )
        .then((r) => r.rows);
    expect((await zaman.tick(T0, tenantId)).notifications).toBe(1);
    expect(await zil()).toEqual([
      {
        kind: 'dispatch_done',
        text: expect.stringMatching(
          /^Gönderim tamamlandı: .+ — 2\/2 iletildi\.$/,
        ),
        href: `/gonderimler/${dalga}`,
      },
    ]);
    // Aynı olay ikinci turda yeniden yazılmaz
    expect((await zaman.tick(sonra(1), tenantId)).notifications).toBe(0);
    await zaman.tick(sonra(5), tenantId);
    expect((await zil()).map((n) => n.kind)).toEqual([
      'dispatch_done',
      'results_open',
    ]);
    expect((await zil())[1].href).toMatch(/^\/raporlar\/\d+$/);
  });

  it('anketin açık başka gönderimi varsa anket bitmez', async () => {
    await dalgaKur({ kisi: 1, bitis: sonra(5) });
    await dalgaKur({ kisi: 1, bitis: sonra(10) });
    await zaman.tick(T0, tenantId);
    await zaman.tick(sonra(5), tenantId);
    expect(await anketDurumu()).toBe('live');
    await zaman.tick(sonra(10), tenantId);
    expect(await anketDurumu()).toBe('closed');
  });
});
