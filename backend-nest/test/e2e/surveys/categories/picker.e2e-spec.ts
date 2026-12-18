// Anket kategorisi seçici uçları: liste, oluşturma, ad kuralları.
// Sözleşme: frontend/packages/api/src/surveys.ts (categoriesApi)
import { describe, expect, it } from 'vitest';
import {
  ANKETCI,
  OKUR,
  giris,
  kategoriKur,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('picker');

describe('anket kategorisi seçici uçları', () => {
  it('oturumsuz 401; izni olmayan da listeyi görür ama kategori açamaz (403)', async () => {
    await sunucu.get('/api/survey-categories').expect(401);
    await kategoriKur('Bağlılık');
    const okur = await giris(OKUR);
    const liste = await sunucu
      .get('/api/survey-categories')
      .set('Cookie', okur)
      .expect(200);
    expect(liste.body).toEqual([
      {
        id: expect.any(String),
        name: 'Bağlılık',
        color: '#d6b092',
        active: true,
      },
    ]);
    const red = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', okur)
      .send({ name: 'Yeni', color: '#6b9bd1' })
      .expect(403);
    expect(red.body.code).toBe('FORBIDDEN');
  });

  it('survey.create izniyle kategori açılır; boşluklar sadeleşir, log yazılır', async () => {
    const oturum = await giris(ANKETCI);
    const res = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: '  İş   Güvenliği ', color: '#4caf7d' })
      .expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'İş Güvenliği',
      color: '#4caf7d',
      active: true,
    });
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='surveyCategory' AND subject_id=$2`,
      [tenantId, res.body.id],
    );
    expect(log.rows.map((r) => r.action)).toEqual(['surveyCategory.create']);
  });

  it('aynı adlı aktif kategori 409 CATEGORY_EXISTS + existingId (Türkçe büyük/küçük harf duyarsız)', async () => {
    const varolan = await kategoriKur('İş Güvenliği');
    const oturum = await giris(ANKETCI);
    const res = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: 'iş güvenliği', color: '#4caf7d' })
      .expect(409);
    expect(res.body).toEqual({
      code: 'CATEGORY_EXISTS',
      fields: { existingId: varolan },
    });
  });

  it('pasif kategorinin adı yeniden kullanılabilir', async () => {
    await kategoriKur('Eski', false);
    const oturum = await giris(ANKETCI);
    await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: 'Eski', color: '#4caf7d' })
      .expect(201);
  });

  it('boş/uzun ad ve bozuk renk 422', async () => {
    const oturum = await giris(ANKETCI);
    const bos = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: '   ', color: '#4caf7d' });
    expect(bos.status).toBe(422);
    expect(bos.body.fields).toEqual({ name: 'invalid' });
    const uzun = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: 'x'.repeat(41), color: '#4caf7d' });
    expect(uzun.status).toBe(422);
    const renk = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: 'Renk', color: 'kirmizi' });
    expect(renk.status).toBe(422);
    expect(renk.body.fields).toEqual({ color: 'invalid' });
  });
});
