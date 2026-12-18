// Otomatik aksiyon ayarı (/settings/auto-actions) ve elle aksiyon kuralları (/settings/action-rules).
import { describe, expect, it } from 'vitest';
import {
  adminCerez,
  adminId,
  anketId,
  birimYonetimliId,
  normalCerez,
  ortamiKur,
  tenantId,
  u,
} from './ortam.js';

ortamiKur('settings');

describe('otomatik aksiyon ayarı (/api/settings/auto-actions)', () => {
  it('tanımsız ayar alanını reddeder', async () => {
    await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', adminCerez)
      .send({ enabled: true, threshold: 6, minN: 5, unexpected: true })
      .expect(400);
  });

  it('süper yönetici olmayan kullanıcıya 403 döner', async () => {
    await u.sunucu
      .get('/api/settings/auto-actions')
      .set('Cookie', normalCerez)
      .expect(403);
    await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', normalCerez)
      .send({ enabled: true, threshold: 6, minN: 5 })
      .expect(403);
  });

  it('varsayılanları döner, geçersiz eşik ve minN değerini 422 ile reddeder, kaydedince denetim logu yazar', async () => {
    expect(
      (
        await u.sunucu
          .get('/api/settings/auto-actions')
          .set('Cookie', adminCerez)
          .expect(200)
      ).body,
    ).toEqual({
      enabled: false,
      threshold: 6,
      minN: 10,
    });

    const r1 = await u.sunucu
      .put('/api/settings/auto-actions')
      .set('Cookie', adminCerez)
      .send({ enabled: true, threshold: 11, minN: 3 })
      .expect(422);
    expect(r1.body.fields).toEqual({ threshold: 'invalid', minN: 'invalid' });

    const beklenen = { enabled: true, threshold: 6, minN: 5 };
    expect(
      (
        await u.sunucu
          .put('/api/settings/auto-actions')
          .set('Cookie', adminCerez)
          .send(beklenen)
          .expect(200)
      ).body,
    ).toEqual(beklenen);
    expect(
      (
        await u.sunucu
          .get('/api/settings/auto-actions')
          .set('Cookie', adminCerez)
          .expect(200)
      ).body,
    ).toEqual(beklenen);

    const log = await u.tek<{ action: string }>(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND action='auto_action.update' ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(log?.action).toBe('auto_action.update');
  });
});

describe('elle aksiyon kuralları (/api/settings/action-rules)', () => {
  const gecerliKural = (ek: Record<string, unknown> = {}) => ({
    surveyId: anketId,
    name: 'Düşük puan kuralı',
    condition: { kind: 'low_score', threshold: 6 },
    titleTpl: 'Acil düşük puan takibi',
    descTpl: 'Müşteri geri dönüş bekliyor',
    priority: 'high',
    dueDays: 7,
    routes: [
      {
        match: { kind: 'unit', unitId: birimYonetimliId },
        targetKind: 'respondent_unit_manager',
      },
      { match: { kind: 'default' }, targetKind: 'user', targetUserId: adminId },
    ],
    ...ek,
  });

  it('süper yönetici olmayan kullanıcıya 403 döner', async () => {
    await u.sunucu
      .get('/api/settings/action-rules')
      .set('Cookie', normalCerez)
      .expect(403);
    await u.sunucu
      .post('/api/settings/action-rules')
      .set('Cookie', normalCerez)
      .send(gecerliKural())
      .expect(403);
  });

  it('geçersiz girdileri 422 ile reddeder', async () => {
    for (const bozuk of [
      { name: '   ' },
      { condition: { kind: 'low_score', threshold: 20 } },
      {
        routes: [
          {
            match: { kind: 'unit', unitId: birimYonetimliId },
            targetKind: 'user',
            targetUserId: adminId,
          },
        ],
      },
    ]) {
      await u.sunucu
        .post('/api/settings/action-rules')
        .set('Cookie', adminCerez)
        .send(gecerliKural(bozuk))
        .expect(422);
    }
  });

  it('kural eklenir, listelenir, aynısı 409 verir, güncellenir, silinir; olmayan kural 404 verir', async () => {
    const olusan = (
      await u.sunucu
        .post('/api/settings/action-rules')
        .set('Cookie', adminCerez)
        .send(gecerliKural())
        .expect(201)
    ).body;
    expect(olusan).toMatchObject({
      name: 'Düşük puan kuralı',
      priority: 'high',
    });
    expect(olusan.routes).toHaveLength(2);
    expect(
      (
        await u.sunucu
          .get('/api/settings/action-rules')
          .set('Cookie', adminCerez)
          .expect(200)
      ).body,
    ).toHaveLength(1);

    await u.sunucu
      .post('/api/settings/action-rules')
      .set('Cookie', adminCerez)
      .send(gecerliKural())
      .expect(409);

    const guncel = (
      await u.sunucu
        .put(`/api/settings/action-rules/${olusan.id}`)
        .set('Cookie', adminCerez)
        .send(
          gecerliKural({
            name: 'Güncel kural',
            status: 'paused',
            priority: 'low',
          }),
        )
        .expect(200)
    ).body;
    expect(guncel).toMatchObject({
      name: 'Güncel kural',
      status: 'paused',
      priority: 'low',
    });

    await u.sunucu
      .delete(`/api/settings/action-rules/${olusan.id}`)
      .set('Cookie', adminCerez)
      .expect(204);
    await u.sunucu
      .delete(`/api/settings/action-rules/${olusan.id}`)
      .set('Cookie', adminCerez)
      .expect(404);
    await u.sunucu
      .put('/api/settings/action-rules/999999999')
      .set('Cookie', adminCerez)
      .send(gecerliKural())
      .expect(404);
  });
});
