// Başka cihazda devam: SMS koduyla devralma, limitler ve kod ömrü.

import { describe, expect, it } from 'vitest';
import {
  ac,
  cihazCerezi,
  crypto,
  davet,
  ortamiKur,
  pool,
  sunucu,
  surucu,
  tenantId,
} from './ortam.js';

ortamiKur('takeover');

describe('başka cihazda devam (devralma)', () => {
  const istek = (token: string, cerez?: string) => {
    const r = sunucu.post(`/api/f/${token}/takeover/request`);
    return cerez ? r.set('Cookie', cerez) : r;
  };
  const dogrula = (token: string, code: string, cerez?: string) => {
    const r = sunucu.post(`/api/f/${token}/takeover/verify`);
    return (cerez ? r.set('Cookie', cerez) : r).send({ code });
  };
  /** Telefonu kayıtlı davet; SMS'le giden son kodu okur. */
  async function telefonluDavet(o: { devralma?: string } = {}) {
    const d = await davet(o);
    await pool.query(
      `UPDATE people.persons p SET phone_enc=$2, phone_bidx=$3
         FROM dist.invitations i WHERE i.person_id = p.id AND i.id = $1`,
      [d.id, crypto.encryptPhone('+905557776655'), Buffer.from(`otp-${d.id}`)],
    );
    return d;
  }
  const sonKod = () =>
    /Anket kodunuz: (\d{6})/.exec(surucu.giden.at(-1)?.text ?? '')?.[1] ?? '';

  beforeEach(() => {
    surucu.giden = [];
  });

  it('kod kayıtlı telefona gider (linksiz); doğru kodla bu cihaz devralır, eski cihaz düşer', async () => {
    const d = await telefonluDavet();
    const eski = cihazCerezi(await ac(d.token).expect(200))!;
    const { leaseId: eskiKilit } = (
      await sunucu
        .post(`/api/f/${d.token}/lease`)
        .set('Cookie', eski)
        .expect(200)
    ).body;

    await istek(d.token).expect(204);
    expect(surucu.giden).toHaveLength(1);
    expect(surucu.giden[0]!.to).toBe('+905557776655');
    expect(surucu.giden[0]!.text).toMatch(
      /^Anket kodunuz: \d{6}\. Bu kodu kimseyle paylaşmayın\.$/,
    );
    const kod = sonKod();

    const yanlis = kod === '000000' ? '111111' : '000000';
    expect((await dogrula(d.token, yanlis).expect(422)).body).toEqual({
      code: 'TAKEOVER_CODE_WRONG',
      fields: { remaining: '4' },
    });
    const ok = await dogrula(d.token, kod).expect(200);
    const yeni = cihazCerezi(ok)!;
    expect(ok.body.leaseId).toMatch(/^[0-9a-f-]{36}$/);

    expect((await ac(d.token, yeni).expect(200)).body.status).toBe('ok');
    expect((await ac(d.token, eski).expect(200)).body.status).toBe(
      'locked_elsewhere',
    );
    // Eski cihazın kilit yenilemesi reddedilir → uygulama "taşındı" der
    await sunucu
      .post(`/api/f/${d.token}/lease/heartbeat`)
      .set('Cookie', eski)
      .send({ leaseId: eskiKilit })
      .expect(409);
    // Kod tek kullanımlık: aynı kodla ikinci deneme (başka çerezsiz cihazdan) geçmez
    expect((await dogrula(d.token, kod).expect(422)).body.code).toBe(
      'TAKEOVER_CODE_EXPIRED',
    );
    // İşlem logu: kod istendi → yanlış kod (reddedildi) → devralındı
    const log = await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND action LIKE 'fill.takeover%'
          AND subject_id IN ($2, $3) ORDER BY id`,
      [tenantId, d.id, d.dalga],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'fill.takeoverRequested',
      'fill.takeoverFailed',
      'fill.takeoverDone',
    ]);
    expect(log.rows[1].meta).toEqual({ result: 'denied', remaining: 4 });
  });

  it('günde en çok 1 kod; toplam en çok 3', async () => {
    const d = await telefonluDavet();
    await ac(d.token).expect(200);
    await istek(d.token).expect(204);
    const r = (await istek(d.token).expect(429)).body;
    expect(r).toMatchObject({
      code: 'TAKEOVER_LIMIT',
      fields: { reason: 'daily' },
    });
    expect(r.fields.next).toBeTruthy();
    // Önceki iki kod günler önce gitmiş say: toplam 3'e ulaşınca hiç olmaz
    await pool.query(
      `UPDATE dist.messages SET created_at = now() - interval '3 days' WHERE invitation_id=$1 AND kind='otp'`,
      [d.id],
    );
    await pool.query(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, state, created_at)
       VALUES ($1,'otp','sms','\\x01',$2,'sent', now() - interval '2 days'),
              ($1,'otp','sms','\\x01',$3,'sent', now() - interval '2 days')`,
      [d.id, `otp-eski-1-${d.id}`, `otp-eski-2-${d.id}`],
    );
    expect((await istek(d.token).expect(429)).body.fields).toEqual({
      reason: 'total',
    });
  });

  it('5 yanlış denemede kod ölür (doğru kod da artık geçmez)', async () => {
    const d = await telefonluDavet();
    await ac(d.token).expect(200);
    await istek(d.token).expect(204);
    const kod = sonKod();
    const yanlis = kod === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) await dogrula(d.token, yanlis).expect(422);
    expect((await dogrula(d.token, yanlis).expect(422)).body.code).toBe(
      'TAKEOVER_LOCKED',
    );
    expect((await dogrula(d.token, kod).expect(422)).body.code).toBe(
      'TAKEOVER_LOCKED',
    );
  });

  it('aynı anda gönderilen denemeler 5 hakkı aşamaz (hak karşılaştırmadan önce ayrılır)', async () => {
    const d = await telefonluDavet();
    await ac(d.token).expect(200);
    await istek(d.token).expect(204);
    const kod = sonKod();
    const yanlis = kod === '000000' ? '111111' : '000000';
    const yanitlar = await Promise.all(
      Array.from({ length: 12 }, () => dogrula(d.token, yanlis)),
    );
    expect(yanitlar.every((r) => r.status === 422)).toBe(true);
    // Karşılaştırma yapılan her deneme loga düşer: tam 5 tane
    const log = await pool.query(
      `SELECT count(*)::int AS n FROM audit.log WHERE tenant_id=$1 AND action = 'fill.takeoverFailed'
          AND subject_id IN ($2, $3)`,
      [tenantId, d.id, d.dalga],
    );
    expect(log.rows[0].n).toBe(5);
    expect((await dogrula(d.token, kod).expect(422)).body.code).toBe(
      'TAKEOVER_LOCKED',
    );
  });

  it('süresi geçen kod geçmez', async () => {
    const d = await telefonluDavet();
    await ac(d.token).expect(200);
    await istek(d.token).expect(204);
    await pool.query(
      `UPDATE dist.takeover_codes SET expires_at = now() - interval '1 second' WHERE invitation_id=$1`,
      [d.id],
    );
    expect((await dogrula(d.token, sonKod()).expect(422)).body.code).toBe(
      'TAKEOVER_CODE_EXPIRED',
    );
  });

  it('gerek yoksa, devralma kapalıysa ya da telefon yoksa kod gönderilmez', async () => {
    const d = await telefonluDavet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    expect((await istek(d.token, cerez).expect(409)).body.code).toBe(
      'TAKEOVER_NOT_NEEDED',
    );

    const kapali = await telefonluDavet({ devralma: 'none' });
    await ac(kapali.token).expect(200);
    expect((await istek(kapali.token).expect(409)).body.code).toBe(
      'TAKEOVER_DISABLED',
    );

    const telsiz = await davet();
    await ac(telsiz.token).expect(200);
    expect((await istek(telsiz.token).expect(422)).body.code).toBe('NO_PHONE');
    expect(surucu.giden).toHaveLength(0);
  });
});
