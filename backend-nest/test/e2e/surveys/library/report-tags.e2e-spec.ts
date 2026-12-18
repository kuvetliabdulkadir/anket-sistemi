// Rapor etiketleri ve /meta/survey uçları.
// Sözleşme: frontend/packages/api/src/settings.ts (reportTagsApi), surveys.ts (metaApi).
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  ANKETCI,
  OKUR,
  giris,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('report-tags');

describe('rapor etiketleri', () => {
  it('yalnız süper yönetici; ekle, yeniden adlandır, pasife al; günlüğe yazılır', async () => {
    const anketci = await giris(ANKETCI);
    await sunucu.get('/api/report-tags').set('Cookie', anketci).expect(403);
    await sunucu
      .post('/api/report-tags')
      .set('Cookie', anketci)
      .send({ name: 'Bağlılık' })
      .expect(403);

    const admin = await giris(ADMIN);
    const yeni = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: '  Bağlılık ' })
      .expect(201);
    expect(yeni.body).toEqual({
      id: expect.any(String),
      name: 'Bağlılık',
      active: true,
      questionCount: 0,
    });

    const duz = await sunucu
      .put(`/api/report-tags/${yeni.body.id}`)
      .set('Cookie', admin)
      .send({ name: 'Bağlılık ve Aidiyet', active: false })
      .expect(200);
    expect(duz.body).toMatchObject({
      name: 'Bağlılık ve Aidiyet',
      active: false,
    });

    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='reportTag' AND subject_id=$2 ORDER BY id`,
      [tenantId, yeni.body.id],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'reportTag.create',
      'reportTag.update',
    ]);
  });

  it('aynı ad (Türkçe harf duyarsız, pasifler dahil) ve boş/uzun ad 422', async () => {
    const admin = await giris(ADMIN);
    const a = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'İş Yükü' })
      .expect(201);
    await sunucu
      .put(`/api/report-tags/${a.body.id}`)
      .set('Cookie', admin)
      .send({ name: 'İş Yükü', active: false })
      .expect(200);
    const ayni = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'iş yükü' })
      .expect(422);
    expect(ayni.body.fields).toEqual({ name: 'taken' });
    const uzun = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'x'.repeat(31) })
      .expect(422);
    expect(uzun.body.fields).toEqual({ name: 'required' });
    await sunucu
      .put('/api/report-tags/999999999')
      .set('Cookie', admin)
      .send({ name: 'X', active: true })
      .expect(404);
  });

  it('Türkçe karakter ve harf büyüklüğü farkı aynı etiket; ilk harf büyük kaydedilir', async () => {
    const admin = await giris(ADMIN);
    const a = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: '  bağımlılık ' })
      .expect(201);
    expect(a.body.name).toBe('Bağımlılık');
    for (const ad of ['bagımlılık', 'Bağimlilik', 'BAĞIMLILIK', 'bagimlilik']) {
      const r = await sunucu
        .post('/api/report-tags')
        .set('Cookie', admin)
        .send({ name: ad })
        .expect(422);
      expect(r.body.fields).toEqual({ name: 'taken' });
    }
    // Veritabanı da aynı kuralı uygular (aynı anda gelen iki isteğe karşı son engel)
    await expect(
      pool.query(
        `INSERT INTO survey.report_tags (tenant_id, name) VALUES ($1, 'BAGIMLILIK')`,
        [tenantId],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('düzenleyiciden ekleme: anket oluşturabilen ekler, aynı sayılan varsa o seçilir; pasif seçilemez', async () => {
    const okur = await giris(OKUR);
    await sunucu
      .post('/api/meta/report-tags')
      .set('Cookie', okur)
      .send({ name: 'Ücret' })
      .expect(403);

    const anketci = await giris(ANKETCI);
    const yeni = await sunucu
      .post('/api/meta/report-tags')
      .set('Cookie', anketci)
      .send({ name: 'ücret' })
      .expect(200);
    expect(yeni.body).toEqual({ name: 'Ücret', existed: false });
    const ayni = await sunucu
      .post('/api/meta/report-tags')
      .set('Cookie', anketci)
      .send({ name: 'UCRET' })
      .expect(200);
    expect(ayni.body).toEqual({ name: 'Ücret', existed: true });
    const meta = await sunucu
      .get('/api/meta/survey')
      .set('Cookie', anketci)
      .expect(200);
    expect(meta.body.reportTags).toEqual(['Ücret']);

    const admin = await giris(ADMIN);
    const liste = (
      await sunucu.get('/api/report-tags').set('Cookie', admin).expect(200)
    ).body as { id: string; name: string }[];
    const ucret = liste.find((t) => t.name === 'Ücret')!;
    await sunucu
      .put(`/api/report-tags/${ucret.id}`)
      .set('Cookie', admin)
      .send({ name: 'Ücret', active: false })
      .expect(200);
    const pasif = await sunucu
      .post('/api/meta/report-tags')
      .set('Cookie', anketci)
      .send({ name: 'ucret' })
      .expect(422);
    expect(pasif.body.fields).toEqual({ name: 'inactive' });
    const log = await pool.query(
      `SELECT count(*)::int AS n FROM audit.log WHERE tenant_id=$1 AND action='reportTag.create' AND subject_id=$2`,
      [tenantId, ucret.id],
    );
    expect(log.rows[0].n).toBe(1); // iki istek, tek etiket
  });
});

describe('GET /meta/survey', () => {
  it('eşik alt sınırı ayardan, üst sınır 1000; yalnız aktif etiketler', async () => {
    const admin = await giris(ADMIN);
    const a = await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'Yönetici' })
      .expect(201);
    await sunucu
      .post('/api/report-tags')
      .set('Cookie', admin)
      .send({ name: 'Bağlılık' })
      .expect(201);
    await sunucu
      .put(`/api/report-tags/${a.body.id}`)
      .set('Cookie', admin)
      .send({ name: 'Yönetici', active: false })
      .expect(200);
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'privacy.min_group_floor', '7'::jsonb)`,
      [tenantId],
    );

    const okur = await giris(OKUR);
    const res = await sunucu
      .get('/api/meta/survey')
      .set('Cookie', okur)
      .expect(200);
    expect(res.body).toEqual({
      thresholdFloor: 7,
      thresholdMax: 1000,
      reportTags: ['Bağlılık'],
      photoMax: 10,
    });
  });

  it('ayar yoksa alt sınır 5; oturumsuz 401', async () => {
    await sunucu.get('/api/meta/survey').expect(401);
    const oturum = await giris(ANKETCI);
    const res = await sunucu
      .get('/api/meta/survey')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toEqual({
      thresholdFloor: 5,
      thresholdMax: 1000,
      reportTags: [],
      photoMax: 10,
    });
  });
});
