// Aksiyon bildirimleri: atama postası ve zili, gecikme postası, son güne kalan hatırlatma.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ortamiKur,
  ac,
  bildirim,
  govde,
  id,
  kurucu,
  oturum,
  pool,
  sunucu,
  tenantId,
  zil,
  SORUMLU,
  YONETICI,
} from './ortam.js';

ortamiKur('notifications');

beforeEach(() => {
  kurucu.giden = [];
});

describe('aksiyon bildirimleri', () => {
  /** Bugün İstanbul 10:00 (09:00 sonrası), istenirse gün kaydırılarak. */
  // Gün İstanbul'a göre alınır (kayıt tarihleri de öyle): gece 00–03 arası UTC günü bir geride kalır
  // SQL'de son tarih de İstanbul gününe göre yazılır; current_date veritabanının saat dilimine
  // bağlıdır (CI'da UTC) ve gece yarısından sonra servisin "bugün"ünden bir gün geride kalır.
  const IST_BUGUN = `(now() AT TIME ZONE 'Europe/Istanbul')::date`;
  const saat = (gun = 0, utcSaat = 7) => {
    const ist = new Date(Date.now() + 3 * 3600_000);
    return new Date(
      Date.UTC(
        ist.getUTCFullYear(),
        ist.getUTCMonth(),
        ist.getUTCDate() + gun,
        utcSaat,
      ),
    );
  };

  it('atamada sorumluya bağlantılı posta ve zil bildirimi gider; kendine atamada gitmez; sorumlu değişince yenisine gider', async () => {
    const a = await ac();
    await bildirim.sonPosta;
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]).toMatchObject({
      to: SORUMLU,
      subject: expect.stringContaining('size yeni bir aksiyon atandı'),
    });
    expect(kurucu.giden[0]!.text).toMatch(/\/a\/[A-Za-z0-9_-]{16,}/);
    expect(kurucu.giden[0]!.text).not.toContain('Dinlenme alanı'); // açıklama postaya girmez

    kurucu.giden = [];
    await ac({ ownerId: id.yonetici });
    await bildirim.sonPosta;
    expect(kurucu.giden).toHaveLength(0);

    await sunucu
      .put(`/api/actions/${a.id}`)
      .set('Cookie', oturum.admin!)
      .send(govde({ ownerId: id.yonetici }))
      .expect(200);
    await bildirim.sonPosta;
    expect(kurucu.giden.map((m) => m.to)).toEqual([YONETICI]);

    // Zil: sorumluya bir atama bildirimi; kendine atamada yok
    const z = await zil('sorumlu');
    expect(z).toHaveLength(1);
    expect(z[0]).toMatchObject({
      kind: 'action_assigned',
      href: `/aksiyonlar/${a.id}`,
      read: false,
    });
    expect((await zil('yonetici')).map((n) => n.kind)).toEqual([
      'action_assigned',
    ]);
    // Tek bildirim: başkası okundu yapamaz; sahibi tıklayınca okundu; geçersiz kimlik 204
    await sunucu
      .post(`/api/notifications/${z[0]!.id}/read`)
      .set('Cookie', oturum.yonetici!)
      .expect(204);
    expect((await zil('sorumlu'))[0]!.read).toBe(false);
    await sunucu
      .post(`/api/notifications/${z[0]!.id}/read`)
      .set('Cookie', oturum.sorumlu!)
      .expect(204);
    expect((await zil('sorumlu'))[0]!.read).toBe(true);
    await sunucu
      .post('/api/notifications/abc/read')
      .set('Cookie', oturum.sorumlu!)
      .expect(204);
    // Hepsini okundu say
    await sunucu
      .post('/api/notifications/read-all')
      .set('Cookie', oturum.sorumlu!)
      .expect(204);
    expect((await zil('sorumlu'))[0]!.read).toBe(true);
  });

  it('gecikme postası 09:00 öncesi gitmez; sorumlu başına tek posta gider; aynı gün tekrar yok, ertesi gün yine gider', async () => {
    const a = await ac({ title: 'Birinci iş' });
    const b = await ac({ title: 'İkinci iş' });
    const bitti = await ac({ title: 'Biten iş' });
    await pool.query(
      `UPDATE act.actions SET due_on = current_date - 3 WHERE id = ANY($1::bigint[])`,
      [[a.id, b.id, bitti.id]],
    );
    await sunucu
      .post(`/api/actions/${bitti.id}/state`)
      .set('Cookie', oturum.sorumlu!)
      .send({ state: 'done' })
      .expect(200);
    await bildirim.sonPosta;
    kurucu.giden = [];

    expect(await bildirim.gecikmeTuru(saat(0, 5), tenantId)).toBe(0); // 08:00
    expect(await bildirim.gecikmeTuru(saat(0), tenantId)).toBe(1);
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]).toMatchObject({
      to: SORUMLU,
      subject: expect.stringContaining('2 gecikmiş aksiyon'),
    });
    expect(kurucu.giden[0]!.text).not.toContain('Biten iş');

    expect(await bildirim.gecikmeTuru(saat(0, 12), tenantId)).toBe(0);
    // Zil: gecikmiş her iş için günde bir bildirim (biten iş yok)
    const gecikme = async () =>
      (await zil('sorumlu')).filter((n) => n.kind === 'action_overdue');
    expect((await gecikme()).map((n) => n.href).sort()).toEqual(
      [`/aksiyonlar/${a.id}`, `/aksiyonlar/${b.id}`].sort(),
    );
    expect(await bildirim.gecikmeTuru(saat(1), tenantId)).toBe(1);
    expect(await gecikme()).toHaveLength(4);
  });

  it('son güne 2 gün kala sorumlu başına tek posta gider; aynı son tarih için tekrar yok, tarih değişince yeniden gider', async () => {
    const yarin = await ac({ title: 'Yarın biten' });
    const obur = await ac({ title: 'Öbür gün biten' });
    const uzak = await ac({ title: 'Uzak iş' });
    const yeni = await ac({ title: 'Bugün açılan' });
    await pool.query(
      `UPDATE act.actions SET created_at = now() - interval '3 days',
              due_on = CASE id WHEN $1 THEN ${IST_BUGUN} + 1 WHEN $2 THEN ${IST_BUGUN} + 2 ELSE ${IST_BUGUN} + 5 END
        WHERE id = ANY($3::bigint[])`,
      [yarin.id, obur.id, [yarin.id, obur.id, uzak.id]],
    );
    await pool.query(
      `UPDATE act.actions SET due_on = ${IST_BUGUN} + 2 WHERE id = $1`,
      [yeni.id],
    );
    await bildirim.sonPosta;
    kurucu.giden = [];

    expect(await bildirim.hatirlatmaTuru(saat(0, 5), tenantId)).toBe(0); // 08:00
    // SMTP kesintisi: posta gitmez, işaret geri alınır; sonraki turda yeniden denenir
    kurucu.kapali = true;
    try {
      expect(await bildirim.hatirlatmaTuru(saat(0, 6), tenantId)).toBe(0);
    } finally {
      kurucu.kapali = false;
    }
    expect(await bildirim.hatirlatmaTuru(saat(0), tenantId)).toBe(1);
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]).toMatchObject({
      to: SORUMLU,
      subject: expect.stringContaining('2 aksiyonun son tarihi yaklaşıyor'),
    });
    expect(kurucu.giden[0]!.text).toContain('Yarın biten');
    expect(kurucu.giden[0]!.text).not.toContain('Uzak iş');
    expect(kurucu.giden[0]!.text).not.toContain('Bugün açılan');

    // Aynı son tarih için ikinci posta yok
    expect(await bildirim.hatirlatmaTuru(saat(0, 12), tenantId)).toBe(0);
    // Son tarih ileri alındı (yine 2 gün içinde): yeni tarih için bir kez daha
    await pool.query(
      `UPDATE act.actions SET due_on = ${IST_BUGUN} + 2 WHERE id = $1`,
      [yarin.id],
    );
    expect(await bildirim.hatirlatmaTuru(saat(0, 13), tenantId)).toBe(1);
    expect(kurucu.giden.at(-1)!.text).toContain('Yarın biten');
    expect(kurucu.giden.at(-1)!.text).not.toContain('Öbür gün biten');
  });
});
