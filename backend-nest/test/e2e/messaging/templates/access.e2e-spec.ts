// Mesaj şablonu uçları: yetki, kişisel şablon görünürlüğü ve güncelleme denetimi.
// Sözleşme: frontend/packages/api/src/settings.ts (messageTemplatesApi)
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  OKUR,
  SABLONCU,
  pool,
  sunucu,
  tenantId,
  giris,
  govde,
  ortamiKur,
} from './ortam.js';
ortamiKur('access');

describe('şablon yetkisi', () => {
  it('oturumsuz 401; izni olmayan 403', async () => {
    await sunucu.get('/api/message-templates').expect(401);

    const oturum = await giris(OKUR);
    const res = await sunucu
      .get('/api/message-templates')
      .set('Cookie', oturum)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('messageTemplates.manage izni yeterli (süper admin şartı yok)', async () => {
    const oturum = await giris(SABLONCU);
    const res = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    expect(res.body).toMatchObject({
      name: 'Davet SMS',
      updatedBy: 'E2E Şabloncu',
    });
  });
});

describe('kişisel şablon ve güncelleme', () => {
  it('başkasının kişisel şablonu listede görünmez ve düzenlenemez', async () => {
    const sabloncu = await giris(SABLONCU);
    const kisisel = await sunucu
      .post('/api/message-templates')
      .set('Cookie', sabloncu)
      .send(govde({ name: 'Şabloncunun kendi metni', corporate: false }))
      .expect(201);

    // Sahibi görüyor.
    const kendi = await sunucu
      .get('/api/message-templates')
      .set('Cookie', sabloncu)
      .expect(200);
    expect(kendi.body.map((t: { id: string }) => t.id)).toContain(
      kisisel.body.id,
    );

    // Süper admin bile başkasının kişisel şablonunu görmez.
    const admin = await giris(ADMIN);
    const adminListe = await sunucu
      .get('/api/message-templates')
      .set('Cookie', admin)
      .expect(200);
    expect(adminListe.body.map((t: { id: string }) => t.id)).not.toContain(
      kisisel.body.id,
    );

    const res = await sunucu
      .put(`/api/message-templates/${kisisel.body.id}`)
      .set('Cookie', admin)
      .send(govde())
      .expect(404);
    expect(res.body.code).toBe('TEMPLATE_NOT_FOUND');
  });

  it('güncelleme metin değişti mi bilgisini denetime yazar', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    await sunucu
      .put(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Davet SMS (yeni)' }))
      .expect(200);

    const kayit = await pool.query<{ meta: Record<string, unknown> }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'messageTemplate.update'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(kayit.rows[0]!.meta).toMatchObject({
      name: 'Davet SMS (yeni)',
      textChanged: false,
    });
  });
});
