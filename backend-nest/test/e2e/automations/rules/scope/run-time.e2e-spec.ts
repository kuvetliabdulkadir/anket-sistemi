// Otomatik gönderim kurallarında çalışma anı birim kapsamı ve olay tahmini.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  M1,
  bayi1,
  bayi2,
  M2,
  TEL_1,
  TEL_2,
  TEL_YENI_1,
  TEL_YENI_2,
  giris,
  kapsamVer,
  kuralAc,
  m1Id,
  olaylar,
  pool,
  sonuclar,
  sunucu,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('run');

describe('çalışma anında kapsam', () => {
  it('boş birim süzgeci kapsamı genişletmez: yalnız kapsamdaki kişiye planlanır', async () => {
    const m1Kural = (await kuralAc(M1, [], true, 201)).body.id as string;
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    expect(await sonuclar(m1Kural)).toEqual({
      '1001': 'planned',
      '1002': 'filter',
    });
  });

  it('süper yöneticinin boş birimli kuralı kurumun tamamına planlar (kurum içi yetki korunur)', async () => {
    const adminKural = (await kuralAc(ADMIN, [], true, 201)).body.id as string;
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    expect(await sonuclar(adminKural)).toEqual({
      '1001': 'planned',
      '1002': 'planned',
    });
  });

  it('sistemde olmayan kişi yalnız kapsamdaki bayide oluşturulur', async () => {
    const m1Kural = (await kuralAc(M1, [], true, 201)).body.id as string;
    await olaylar([
      { tel: TEL_YENI_1, bayi: 'ASCB1' },
      { tel: TEL_YENI_2, bayi: 'ASCB2' },
    ]);
    expect(await sonuclar(m1Kural)).toEqual({
      '1011': 'planned',
      '1012': 'filter',
    });
    const yeni = await pool.query(
      `SELECT phone_last4 FROM people.persons WHERE tenant_id = $1 AND source = 'excel' ORDER BY phone_last4`,
      [tenantId],
    );
    expect(yeni.rows.map((r) => r.phone_last4)).toEqual(['1011']);
  });

  it('sonradan daraltılan yöneticinin etkin kuralı kapsam dışına gönderemez', async () => {
    await kapsamVer(m1Id, [bayi1, bayi2]);
    const id = (await kuralAc(M1, [bayi1, bayi2], true, 201)).body.id as string;
    await kapsamVer(m1Id, [bayi1]);
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    expect(await sonuclar(id)).toEqual({ '1001': 'planned', '1002': 'filter' });
    const dalga = await pool.query(
      `SELECT count(*)::int AS n FROM dist.waves w JOIN dist.invitations i ON i.wave_id = w.id
        JOIN people.persons p ON p.id = i.person_id
       WHERE w.automation_rule_id = $1 AND p.phone_last4 = '1002'`,
      [id],
    );
    expect(dalga.rows[0].n).toBe(0);
  });

  it('kapsamı tamamen kalkan yöneticinin kuralı hiç kimseye göndermez', async () => {
    const id = (await kuralAc(M1, [], true, 201)).body.id as string;
    await kapsamVer(m1Id, []);
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    const s = await sonuclar(id);
    expect(Object.values(s).includes('planned')).toBe(false);
  });
});

describe('tahmin', () => {
  it('olay tahmini kapsamla sınırlı; süper yönetici hepsini sayar', async () => {
    await olaylar([
      { tel: TEL_1, bayi: 'ASCB1' },
      { tel: TEL_2, bayi: 'ASCB2' },
    ]);
    const say = async (kim: string) => {
      const oturum = await giris(kim);
      const res = await sunucu
        .post('/api/automations/estimate')
        .set('Cookie', oturum)
        .send({ eventType: 'sale_completed', units: [] })
        .expect(200);
      return res.body.events as number;
    };
    expect(await say(M1)).toBe(1);
    expect(await say(M2)).toBe(1);
    expect(await say(ADMIN)).toBe(2);
  });
});
