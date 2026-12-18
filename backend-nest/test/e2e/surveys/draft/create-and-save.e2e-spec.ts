// Anket oluşturma, açma ve taslak kaydetme.
import { describe, expect, it } from 'vitest';
import {
  ANKETCI,
  DIGER,
  OKUR,
  bos,
  giris,
  olustur,
  ortamiKur,
  pool,
  sunucu,
  taslak,
  tenantId,
} from './ortam.js';

ortamiKur('olusturma');

describe('anket oluşturma', () => {
  it('boş anket varsayılanlarla açılır; log yazılır', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const res = await sunucu
      .get(`/api/surveys/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toMatchObject({
      id,
      title: 'Bağlılık Anketi',
      categoryId: null,
      status: 'draft',
      version: 1,
      published: false,
      etag: '1.0',
      sections: [],
      settings: { privacy: 'anonymous', threshold: 5 },
    });
    expect(typeof res.body.updatedAt).toBe('string');
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_id=$2`,
      [tenantId, id],
    );
    expect(log.rows.map((r) => r.action)).toEqual(['survey.create']);
  });

  it("boş anket karşılama/teşekkür metnini Ayarlar → Doldurma ekranı'ndan alır", async () => {
    const yaz = (k: string, v: string) =>
      pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [tenantId, k, JSON.stringify(v)],
      );
    const oturum = await giris(ANKETCI);
    try {
      // Ayar yokken sabit varsayılan
      const ilk = await sunucu
        .get(`/api/surveys/${await olustur(oturum)}`)
        .set('Cookie', oturum)
        .expect(200);
      expect(ilk.body.welcomeText).toBe(
        'Görüşleriniz bizim için önemli. Anket birkaç dakika sürer.',
      );

      await yaz('fill.welcome', 'Kurum karşılaması');
      await yaz('fill.thanks', 'Kurum teşekkürü');
      const res = await sunucu
        .get(`/api/surveys/${await olustur(oturum)}`)
        .set('Cookie', oturum)
        .expect(200);
      expect(res.body).toMatchObject({
        welcomeText: 'Kurum karşılaması',
        thankYouText: 'Kurum teşekkürü',
      });
    } finally {
      await pool.query(
        `DELETE FROM sys.settings WHERE tenant_id = $1 AND key IN ('fill.welcome','fill.thanks')`,
        [tenantId],
      );
    }
  });

  it('izinsiz 403; boş başlık ve geçersiz/pasif kategori 422', async () => {
    const okur = await giris(OKUR);
    await sunucu
      .post('/api/surveys')
      .set('Cookie', okur)
      .send({ title: 'X', categoryId: null, source: bos })
      .expect(403);

    const oturum = await giris(ANKETCI);
    const bosBaslik = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({ title: '   ', categoryId: null, source: bos })
      .expect(422);
    expect(bosBaslik.body.fields).toEqual({ title: 'required' });

    await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({ title: 'X', categoryId: '999999999', source: bos })
      .expect(422);
    const pasif = (
      await pool.query(
        `INSERT INTO survey.categories (tenant_id, name, active) VALUES ($1,'Eski',false) RETURNING id::text`,
        [tenantId],
      )
    ).rows[0].id;
    const res = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({ title: 'X', categoryId: pasif, source: bos })
      .expect(422);
    expect(res.body.fields).toEqual({ categoryId: 'invalid' });
  });

  it('kopya yalnız kendi anketinden; şablon kaynağı henüz yok (404)', async () => {
    const oturum = await giris(ANKETCI);
    const kaynak = await olustur(oturum);
    await sunucu
      .put(`/api/surveys/${kaynak}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.0'))
      .expect(200);

    const kopya = await olustur(oturum, {
      title: 'Kopya',
      source: { kind: 'copy', surveyId: kaynak },
    });
    const res = await sunucu
      .get(`/api/surveys/${kopya}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toMatchObject({
      title: 'Kopya',
      subtitle: 'Yıllık',
      settings: { threshold: 7 },
    });
    expect(res.body.sections[0].questions[0].text).toBe('Memnun musunuz?');

    const diger = await giris(DIGER);
    await sunucu
      .post('/api/surveys')
      .set('Cookie', diger)
      .send({
        title: 'Çalıntı',
        categoryId: null,
        source: { kind: 'copy', surveyId: kaynak },
      })
      .expect(404);
    const sablon = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({
        title: 'Şablondan',
        categoryId: null,
        source: { kind: 'template', templateId: '1' },
      })
      .expect(404);
    expect(sablon.body.code).toBe('TEMPLATE_NOT_FOUND');
  });
});

describe('taslak kaydı', () => {
  it('kaydeder, yeni etag verir; açınca kaydedilen gelir', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const kayit = await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.0'))
      .expect(200);
    expect(kayit.body).toEqual({ etag: '1.1', savedAt: expect.any(String) });

    const res = await sunucu
      .get(`/api/surveys/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toMatchObject({
      title: 'Bağlılık Anketi 2026',
      subtitle: 'Yıllık',
      etag: '1.1',
    });
    expect(res.body.sections).toHaveLength(1);
  });

  it('eski ya da bozuk etag 409 SURVEY_CONFLICT; üstüne yazılmaz', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.0'))
      .expect(200);
    for (const etag of ['1.0', 'bozuk', '2.1']) {
      const res = await sunucu
        .put(`/api/surveys/${id}/draft`)
        .set('Cookie', oturum)
        .send(taslak(etag, { title: 'Eski pencere' }))
        .expect(409);
      expect(res.body.code).toBe('SURVEY_CONFLICT');
    }
    const res = await sunucu
      .get(`/api/surveys/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.title).toBe('Bağlılık Anketi 2026');
  });

  it('aynı etag ile aynı anda iki kayıt: biri geçer, öteki 409', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const [a, b] = await Promise.all([
      sunucu
        .put(`/api/surveys/${id}/draft`)
        .set('Cookie', oturum)
        .send(taslak('1.0', { title: 'A' })),
      sunucu
        .put(`/api/surveys/${id}/draft`)
        .set('Cookie', oturum)
        .send(taslak('1.0', { title: 'B' })),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });

  it('başkasının anketi 404 (açma ve kaydetme); izinsiz kayıt 403', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const diger = await giris(DIGER);
    const ac = await sunucu
      .get(`/api/surveys/${id}`)
      .set('Cookie', diger)
      .expect(404);
    expect(ac.body.code).toBe('SURVEY_NOT_FOUND');
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', diger)
      .send(taslak('1.0'))
      .expect(404);
    const okur = await giris(OKUR);
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', okur)
      .send(taslak('1.0'))
      .expect(403);
  });

  it('yayındaki sürüm kaydedilemez (409 SURVEY_PUBLISHED) ve yayın anındaki içerikle açılır', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.0'))
      .expect(200);
    // Yayınlama 2.5'te; burada doğrudan SQL ile yayına alınır.
    await pool.query(
      `UPDATE survey.versions SET state='published', definition=draft_doc, published_at=now() WHERE survey_id=$1`,
      [id],
    );
    const res = await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.1'))
      .expect(409);
    expect(res.body.code).toBe('SURVEY_PUBLISHED');
    const ac = await sunucu
      .get(`/api/surveys/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(ac.body).toMatchObject({ published: true, subtitle: 'Yıllık' });
  });

  it('ankete bağlı kategori sonradan pasife alınsa da taslak kaydedilir', async () => {
    const kat = (
      await pool.query(
        `INSERT INTO survey.categories (tenant_id, name) VALUES ($1,'Bağlılık') RETURNING id::text`,
        [tenantId],
      )
    ).rows[0].id;
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum, { categoryId: kat });
    await pool.query('UPDATE survey.categories SET active=false WHERE id=$1', [
      kat,
    ]);
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.0', { categoryId: kat }))
      .expect(200);
  });

  it('bozuk belge 422 ve bozuk yerin yolu; eksik ama düzgün taslak kaydedilir', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    const bozuk = await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(
        taslak('1.0', {
          sections: [
            {
              id: 's1',
              title: 'G',
              questions: [{ id: 'q1', type: 'video', text: 'x' }],
            },
          ],
        }),
      )
      .expect(422);
    expect(bozuk.body).toEqual({
      code: 'VALIDATION',
      fields: { sections: 'sections[0].questions[0].type' },
    });
    // Metni boş, seçeneği olmayan soru: yayında engellenir ama taslakta serbest.
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(
        taslak('1.0', {
          sections: [
            {
              id: 's1',
              title: '',
              questions: [{ id: 'q1', type: 'single', text: '' }],
            },
          ],
        }),
      )
      .expect(200);
  });

  it('bilinmeyen alan 400 (gövde biçimi DTO ile denetlenir)', async () => {
    const oturum = await giris(ANKETCI);
    const id = await olustur(oturum);
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.0', { status: 'active' }))
      .expect(400);
  });
});
