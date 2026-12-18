// Ayarlar → WhatsApp uçları: yetki, aç/kapa ve Meta hesabının kaydı. Sözleşme: frontend/packages/api/src/settings.ts
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YONETICI,
  META_ANAHTAR,
  pool,
  sunucu,
  tenantId,
  ilkKayit,
  giris,
  ortamiKur,
} from './ortam.js';
ortamiKur('acma');

describe('Ayarlar → WhatsApp — açma/kapama ve Meta hesabı', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/whatsapp').expect(401);
    const o = await giris(YONETICI);
    await sunucu.get('/api/settings/whatsapp').set('Cookie', o).expect(403);
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true })
      .expect(403);
  });

  it('varsayılan kapalı; açınca okunur, sihirbaz özelliği açılır; denetime fark yazılır', async () => {
    const o = await giris(ADMIN);
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o).expect(200))
        .body,
    ).toMatchObject({ enabled: false, connected: false, tokenSet: false });
    expect(
      (
        await sunucu
          .put('/api/settings/whatsapp')
          .set('Cookie', o)
          .send({ enabled: true })
          .expect(200)
      ).body,
    ).toMatchObject({ enabled: true });
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o)).body,
    ).toMatchObject({ enabled: true });
    const meta = (
      await sunucu.get('/api/waves/wizard').set('Cookie', o).expect(200)
    ).body;
    expect(meta.features.whatsapp).toBe(true);

    // Aynı değer tekrar: denetime yazılmaz
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true })
      .expect(200);
    const { rows } = await pool.query(
      `SELECT meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action='setting.whatsapp'`,
      [tenantId, ilkKayit],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].meta.diff).toEqual([
      { field: 'enabled', before: false, after: true },
    ]);
  });

  it('gövde kuralı: enabled boolean olmalı', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: 'evet' })
      .expect(400);
  });

  it('Meta hesabı: ilk kayıtta anahtar zorunlu, geri okunmaz; denetimde anahtar yok', async () => {
    const o = await giris(ADMIN);
    const put = (b: Record<string, unknown>) =>
      sunucu
        .put('/api/settings/whatsapp')
        .set('Cookie', o)
        .send({ enabled: true, ...b });
    expect(
      (await put({ phoneNumberId: '12ab', apiVersion: 'v21' }).expect(422)).body
        .fields,
    ).toEqual({ phoneNumberId: 'format', apiVersion: 'format' });
    expect(
      (await put({ phoneNumberId: '1234567890' }).expect(422)).body.fields,
    ).toEqual({ secret: 'required' });

    const v = (
      await put({ phoneNumberId: '1234567890', token: META_ANAHTAR }).expect(
        200,
      )
    ).body;
    expect(v).toEqual({
      enabled: true,
      connected: true,
      phoneNumberId: '1234567890',
      apiVersion: 'v25.0',
      wabaId: '',
      tokenSet: true,
      tokenLast4: '1234',
      lastSuccessAt: null,
      lastErrorCode: null,
      webhook: {
        url: expect.toSatisfy(
          (u: unknown) =>
            u === null || String(u).endsWith('/api/webhook/whatsapp'),
        ),
        verifyToken: expect.stringMatching(/^[\w-]{32}$/),
        appSecretSet: false,
        appSecretLast4: null,
        lastWebhookAt: null,
      },
    });
    expect(JSON.stringify(v)).not.toContain(META_ANAHTAR);

    // Anahtarsız güncelleme: eskisi korunur
    await put({ phoneNumberId: '1234567890', apiVersion: 'v22.0' }).expect(200);
    const { rows } = await pool.query(
      `SELECT meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action='setting.whatsapp' ORDER BY id`,
      [tenantId, ilkKayit],
    );
    expect(JSON.stringify(rows)).not.toContain(META_ANAHTAR);
    expect(rows.at(-1).meta.diff).toEqual([
      { field: 'apiVersion', before: 'v25.0', after: 'v22.0' },
    ]);
  });
});
