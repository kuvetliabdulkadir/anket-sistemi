// SMS kuyruk işleyicisi: gönderim, yeniden deneme, engeller ve kuyruktan düşme.
// Gerçek veritabanı; SMS sürücüsü yerine gelenleri kaydeden test sürücüsü takılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { tokenHash } from '../../../src/modules/messaging/lib/invite-link.js';
import {
  SMS_DRIVER,
  SmsSendError,
  type SmsGonderim,
} from '../../../src/modules/messaging/messaging.types.js';
import { InviteTokenService } from '../../../src/modules/messaging/services/invite-token.service.js';
import { MessageWorkerService } from '../../../src/modules/messaging/services/message-worker.service.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';

/** Test sürücüsü: gönderilenleri tutar; `hata` doluysa o hatayı fırlatır. */
const surucu = {
  name: 'test',
  giden: [] as SmsGonderim[],
  hata: null as SmsSendError | null,
  async send(m: SmsGonderim) {
    if (this.hata) throw this.hata;
    this.giden.push(m);
    return { providerMsgId: `t-${this.giden.length}`, segments: 1 };
  },
};

let pool: Pool;
let worker: MessageWorkerService;
let tokens: InviteTokenService;
let crypto: PeopleCryptoService;
let tenantId: string;
let birimId: string;
let kullaniciId: string;
let anketId: string;
let surumId: string;
let sayac = 0;

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_DRIVER)
    .useValue(surucu)
    .compile();
  worker = modul.get(MessageWorkerService);
  tokens = modul.get(InviteTokenService);
  crypto = modul.get(PeopleCryptoService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const q = (s: string, p: unknown[] = []) =>
    pool.query(s, p).then((r) => r.rows[0]);
  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Mesaj','e2e-messaging')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-msg','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  birimId = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,'E2E Mesaj Kök','E2EMSG','e2e_msg_kok'::ltree,0,NULL)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  kullaniciId =
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='mesaj@e2e.local'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'Mesaj','mesaj@e2e.local','x') RETURNING id`,
        [tenantId],
      )
    ).id;
  anketId =
    (
      await q(
        `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='E2E Mesaj Anketi'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'E2E Mesaj Anketi',$2) RETURNING id`,
        [tenantId, kullaniciId],
      )
    ).id;
  surumId =
    (await q(`SELECT id FROM survey.versions WHERE survey_id=$1`, [anketId]))
      ?.id ??
    (
      await q(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).id;
});

afterAll(async () => {
  await pool?.end();
});

beforeEach(async () => {
  surucu.giden = [];
  surucu.hata = null;
  // Önceki çalıştırmaların izleri: bu kurumun gönderimleri ve kişileri.
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  await pool.query(
    `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM dist.suppressions WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.message_templates WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
    tenantId,
  ]);
});

/** Gönderim + kişi + davet + kuyrukta bir mesaj kurar. */
async function kur(
  o: {
    telefon?: string | null;
    smsOk?: boolean;
    durum?: string;
    smsText?: string | null;
    tur?: string;
  } = {},
) {
  const telefon = o.telefon === undefined ? '+905551112233' : o.telefon;
  const dalga = (
    await pool.query(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, opens_at, closes_at, state, sms_text, created_by)
       VALUES ($1,$2,$3,'E2E',now(),'2099-12-01T09:00:00Z',$4,$5,$6) RETURNING id`,
      [
        tenantId,
        anketId,
        surumId,
        o.durum ?? 'sending',
        o.smsText ?? null,
        kullaniciId,
      ],
    )
  ).rows[0].id;
  const kisi = (
    await pool.query(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4, sms_ok)
       VALUES ($1,'Ayşe','Kaya',$2,$3,$4,$5,$6) RETURNING id`,
      [
        tenantId,
        birimId,
        telefon ? crypto.encryptPhone(telefon) : null,
        telefon ? crypto.phoneIndex(telefon) : null,
        telefon ? telefon.slice(-4) : null,
        o.smsOk ?? true,
      ],
    )
  ).rows[0].id;
  const davet = (
    await pool.query(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
       VALUES ($1,$2,$3,$4,'e2e_msg_kok'::ltree,'employee') RETURNING id`,
      [
        dalga,
        kisi,
        Buffer.from(`yer-tutucu-${++sayac}-${Date.now()}`),
        birimId,
      ],
    )
  ).rows[0].id;
  const mesaj = (
    await pool.query(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
       VALUES ($1,$2,'sms',$3,$4) RETURNING id`,
      [
        davet,
        o.tur ?? 'invite',
        telefon ? crypto.phoneIndex(telefon) : Buffer.from('yok'),
        `e2e-msg-${davet}-${o.tur ?? 'invite'}`,
      ],
    )
  ).rows[0].id;
  return { dalga, kisi, davet, mesaj };
}

const mesajOku = (id: string) =>
  pool
    .query(`SELECT * FROM dist.messages WHERE id=$1`, [id])
    .then((r) => r.rows[0]);

describe('SMS kuyruk işleyicisi', () => {
  it('davet SMS’i gider; link davetin token özetiyle eşleşir, metin ve link saklanmaz', async () => {
    const { davet, mesaj } = await kur({
      smsText: 'Merhaba {ad}, {anket_adi} son gün {son_tarih}: {link}',
    });
    const tur = await worker.processBatch(50, tenantId);
    expect(tur).toEqual({ sent: 1, failed: 0, retried: 0, dropped: 0 });

    const sms = surucu.giden[0]!;
    expect(sms.to).toBe('+905551112233');
    expect(sms.text).toMatch(
      /^Merhaba Ayşe, E2E Mesaj Anketi son gün 01\.12\.2099: http/,
    );
    const token = sms.text.split('/').pop()!;
    const d = (
      await pool.query(
        `SELECT token_hash, delivery_state FROM dist.invitations WHERE id=$1`,
        [davet],
      )
    ).rows[0];
    expect(Buffer.compare(d.token_hash, tokenHash(token))).toBe(0);
    expect(d.delivery_state).toBe('sent');
    expect(tokens.token(davet, 1).token).toBe(token);

    const m = await mesajOku(mesaj);
    expect(m.state).toBe('sent');
    expect(m.provider_msg_id).toBe('t-1');
    expect(JSON.stringify(m)).not.toContain(token);
  });

  it('hatırlatma aynı linki taşır (eski SMS’teki link ölmez)', async () => {
    const { davet } = await kur();
    await worker.processBatch(50, tenantId);
    await pool.query(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key) VALUES ($1,'reminder','sms','\\x01',$2)`,
      [davet, `e2e-hat-${davet}`],
    );
    await worker.processBatch(50, tenantId);
    const linkler = surucu.giden.map((g) => g.text.split(' ').pop());
    expect(linkler).toHaveLength(2);
    expect(linkler[0]).toBe(linkler[1]);
  });

  it('şablon yoksa varsayılan metin, kurumun varsayılan şablonu varsa o kullanılır', async () => {
    await pool.query(
      `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, is_default)
       VALUES ($1,'sms','invite','Varsayılan','KURUM {ad} {link}',true)`,
      [tenantId],
    );
    await kur();
    await worker.processBatch(50, tenantId);
    expect(surucu.giden[0]!.text).toMatch(/^KURUM Ayşe http/);
  });

  it('iki işleyici aynı anda çalışınca her mesaj bir kez gider', async () => {
    for (let i = 0; i < 6; i++) await kur({ telefon: `+90555000000${i}` });
    const [a, b] = await Promise.all([
      worker.processBatch(50, tenantId),
      worker.processBatch(50, tenantId),
    ]);
    expect(a.sent + b.sent).toBe(6);
    expect(new Set(surucu.giden.map((g) => g.ref)).size).toBe(6);
    expect(surucu.giden).toHaveLength(6);
  });

  it('geçici hata ertelenir, 3. denemede başarısız olur', async () => {
    const { mesaj } = await kur();
    surucu.hata = new SmsSendError('temporary', true);
    expect((await worker.processBatch(50, tenantId)).retried).toBe(1);
    let m = await mesajOku(mesaj);
    expect(m.state).toBe('queued');
    expect(m.attempts).toBe(1);
    expect(new Date(m.next_attempt_at).getTime()).toBeGreaterThan(
      Date.now() + 30_000,
    );

    // Zamanı geri çekip iki tur daha
    for (const beklenen of ['retried', 'failed'] as const) {
      await pool.query(
        `UPDATE dist.messages SET next_attempt_at = now() WHERE id=$1`,
        [mesaj],
      );
      expect((await worker.processBatch(50, tenantId))[beklenen]).toBe(1);
    }
    m = await mesajOku(mesaj);
    expect(m).toMatchObject({
      state: 'failed',
      attempts: 3,
      error_reason: 'temporary',
    });
  });

  it('geçersiz numara hemen başarısız olur ve kara listeye girer; sonraki mesaj hiç gönderilmez', async () => {
    const ilk = await kur();
    surucu.hata = new SmsSendError('invalid_number', false);
    expect((await worker.processBatch(50, tenantId)).failed).toBe(1);
    expect((await mesajOku(ilk.mesaj)).error_reason).toBe('invalid_number');

    surucu.hata = null;
    await pool.query(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
       SELECT invitation_id, 'reminder', 'sms', to_bidx, 'e2e-kara-' || id FROM dist.messages WHERE id=$1`,
      [ilk.mesaj],
    );
    expect((await worker.processBatch(50, tenantId)).failed).toBe(1);
    expect(surucu.giden).toHaveLength(0);
  });

  it('SMS izni yok → no_consent, telefonu yok → no_phone', async () => {
    const a = await kur({ smsOk: false });
    const b = await kur({ telefon: null });
    await worker.processBatch(50, tenantId);
    expect((await mesajOku(a.mesaj)).error_reason).toBe('no_consent');
    expect((await mesajOku(b.mesaj)).error_reason).toBe('no_phone');
    expect(surucu.giden).toHaveLength(0);
  });

  it('durdurulmuş gönderimin ve doldurulmuş davetin mesajı kuyruktan düşer', async () => {
    const a = await kur({ durum: 'scheduled', telefon: '+905550000001' });
    const b = await kur({ telefon: '+905550000002' });
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE id=$1`,
      [b.davet],
    );
    expect((await worker.processBatch(50, tenantId)).dropped).toBe(2);
    expect(await mesajOku(a.mesaj)).toBeUndefined();
    expect(surucu.giden).toHaveLength(0);
  });
});
