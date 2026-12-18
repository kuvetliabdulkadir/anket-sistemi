// Kuruma özel olay türleri: onaylı oluşturma, kurala bağlama, silme/yeniden adlandırma ve sınır.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  IZINSIZ,
  TEL_A,
  TEL_B,
  TEL_C,
  pool,
  sunucu,
  tenantId,
  oturum,
  q,
  bugun,
  giris,
  kural,
  olustur,
} from './ortam.js';

ortamiKur('custom-event-types');

describe('kuruma özel olay türleri', () => {
  const ice = (b: object) =>
    sunucu.post('/api/settings/events/import').set('Cookie', oturum).send(b);
  const turler = async () =>
    (
      await sunucu
        .get('/api/settings/event-types')
        .set('Cookie', oturum)
        .expect(200)
    ).body as {
      id: string;
      code: string;
      label: string;
      ruleCount: number;
      eventCount: number;
    }[];

  it('yeni tür adı onaysız yazılmaz; onayla açılır, hazır tür adı yeni tür açmaz', async () => {
    const rows = [
      { phone: TEL_A, date: bugun(), type: 'Garanti Teslimi' },
      { phone: TEL_C, date: bugun(), type: 'satış tamamlandı' },
      { phone: TEL_B, date: bugun(), type: '  GARANTİ   teslimi ' },
    ];
    const on = (await ice({ rows }).expect(200)).body;
    expect(on).toEqual({
      needsConfirm: true,
      newTypes: ['Garanti Teslimi'],
      unknownDealers: [],
    });
    expect(await turler()).toEqual([]);
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM dist.automation_events WHERE tenant_id = $1`,
          [tenantId],
        )
      ).n,
    ).toBe(0);

    const r = (await ice({ rows, confirmNewTypes: true }).expect(200)).body;
    expect(r).toMatchObject({ accepted: 3, skipped: [] });
    const t = await turler();
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ label: 'Garanti Teslimi', eventCount: 2 });
    expect(t[0]!.code).toMatch(/^c_[0-9a-f]{10}$/);
    const m = (await sunucu.get('/api/automations/meta').set('Cookie', oturum))
      .body.events as {
      type: string;
      custom?: boolean;
      categories: unknown[];
    }[];
    expect(m.at(-1)).toMatchObject({
      type: t[0]!.code,
      custom: true,
      categories: [],
    });
  });

  it('satırda tür yoksa gövdedeki tür; ikisi de yoksa no_type; aynı gün farklı tür duplicate değil', async () => {
    const r = (
      await ice({
        eventType: 'sale_completed',
        rows: [
          { phone: TEL_A, date: bugun() },
          { phone: TEL_A, date: bugun(), type: 'Sipariş Teslim Edildi' },
        ],
      }).expect(200)
    ).body;
    expect(r).toMatchObject({ accepted: 2, skipped: [] });
    const yok = (
      await ice({ rows: [{ phone: TEL_B, date: bugun() }] }).expect(200)
    ).body;
    expect(yok.skipped).toEqual([{ row: 2, reason: 'no_type' }]);
  });

  it('özel tür kurala bağlanır; kullanımdaki tür silinemez, adı değişir, çakışma 409', async () => {
    await ice({
      rows: [{ phone: TEL_A, date: bugun(), type: 'Taksit Ödemesi' }],
      confirmNewTypes: true,
    }).expect(200);
    await ice({
      rows: [{ phone: TEL_B, date: bugun(), type: 'İade' }],
      confirmNewTypes: true,
    }).expect(200);
    const [taksit, iade] = await turler();
    const id = await olustur({ eventType: taksit!.code });
    expect(id).toBeTruthy();
    await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({
        config: kural({ eventType: taksit!.code, category: 'gold' }),
        activate: false,
      })
      .expect(422);
    expect((await turler())[0]).toMatchObject({ ruleCount: 1, eventCount: 1 });
    await sunucu
      .delete(`/api/settings/event-types/${taksit!.id}`)
      .set('Cookie', oturum)
      .expect(409);
    await sunucu
      .patch(`/api/settings/event-types/${taksit!.id}`)
      .set('Cookie', oturum)
      .send({ label: 'ıade' })
      .expect(409);
    await sunucu
      .patch(`/api/settings/event-types/${iade!.id}`)
      .set('Cookie', oturum)
      .send({ label: 'Satış Tamamlandı' })
      .expect(409);
    const ad = (
      await sunucu
        .patch(`/api/settings/event-types/${taksit!.id}`)
        .set('Cookie', oturum)
        .send({ label: 'Taksit Tahsilatı' })
        .expect(200)
    ).body;
    expect(ad).toMatchObject({ code: taksit!.code, label: 'Taksit Tahsilatı' });
    const liste = (
      await sunucu.get('/api/automations').set('Cookie', oturum).expect(200)
    ).body;
    expect(liste[0].eventLabel).toBe('Taksit Tahsilatı');
    // kullanılmayan tür silinir
    await pool.query(`DELETE FROM dist.automation_events WHERE event_type=$1`, [
      iade!.code,
    ]);
    await sunucu
      .delete(`/api/settings/event-types/${iade!.id}`)
      .set('Cookie', oturum)
      .expect(204);
  });

  it('50 özel tür sınırı 422 types:limit; yönetim yalnız süper yöneticide', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({
      phone: TEL_A,
      date: bugun(),
      type: `Tür ${i}`,
    }));
    const r = await ice({ rows, confirmNewTypes: true }).expect(422);
    expect(r.body.fields).toEqual({ types: 'limit' });
    const o = await giris(IZINSIZ);
    await sunucu.get('/api/settings/event-types').set('Cookie', o).expect(403);
  });
});
