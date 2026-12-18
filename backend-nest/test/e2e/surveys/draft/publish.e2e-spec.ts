// Anket yayınlama, yeni sürüm açma ve eşik sınırları.
import { describe, expect, it } from 'vitest';
import {
  ANKETCI,
  DIGER,
  OKUR,
  giris,
  hazirAnket,
  olustur,
  ortamiKur,
  pool,
  sunucu,
  taslak,
  tenantId,
  TAM,
  HAZIR_AYAR,
} from './ortam.js';

ortamiKur('yayin');

async function satirSayilari(surveyId: string) {
  const r = await pool.query(
    `SELECT (SELECT count(*)::int FROM survey.sections s JOIN survey.versions v ON v.id = s.version_id
              WHERE v.survey_id = $1) AS bolum,
            (SELECT count(*)::int FROM survey.questions q JOIN survey.versions v ON v.id = q.version_id
              WHERE v.survey_id = $1) AS soru`,
    [surveyId],
  );
  return r.rows[0];
}

describe('yayınlama', () => {
  it('belge tablolara açılır, anlık görüntü ve özeti yazılır, anket Planlı olur', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    const res = await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toMatchObject({
      id,
      published: true,
      status: 'scheduled',
      version: 1,
    });

    const sorular = await pool.query(
      `SELECT q.key, q.type::text AS type, q.dimension, q.settings->>'id' AS cid,
              (SELECT array_agg(o.value ORDER BY o.sort) FROM survey.question_options o WHERE o.question_id = q.id) AS secenek,
              (SELECT array_agg(m.row_key) FROM survey.matrix_rows m WHERE m.question_id = q.id) AS satir,
              (SELECT l.condition FROM survey.logic_rules l WHERE l.target_question_id = q.id) AS kosul
         FROM survey.questions q JOIN survey.versions v ON v.id = q.version_id
        WHERE v.survey_id = $1 ORDER BY q.sort`,
      [id],
    );
    expect(sorular.rows).toEqual([
      {
        key: 'Q1',
        type: 'single',
        dimension: null,
        cid: 'qa',
        secenek: ['o1', 'o2', '__other'],
        satir: null,
        kosul: null,
      },
      {
        key: 'Q2',
        type: 'scale5',
        dimension: 'Bağlılık',
        cid: 'qb',
        secenek: null,
        satir: null,
        kosul: null,
      },
      {
        key: 'Q3',
        type: 'matrix',
        dimension: null,
        cid: 'qc',
        secenek: null,
        satir: ['r1'],
        kosul: { and: [{ in: [{ var: 'Q1' }, ['o1']] }] },
      },
    ]);

    // Özet, veritabanından GERİ OKUNAN belgeyle de tutmalı (jsonb anahtar sırasını değiştirir).
    const { belgeOzeti } =
      await import('../../../../src/modules/surveys/lib/survey-publish.js');
    const v = (
      await pool.query(
        'SELECT definition, definition_hash FROM survey.versions WHERE survey_id = $1',
        [id],
      )
    ).rows[0];
    expect(belgeOzeti(v.definition).equals(v.definition_hash)).toBe(true);

    const log = await pool.query(
      'SELECT action FROM audit.log WHERE tenant_id = $1 AND subject_id = $2 ORDER BY id',
      [tenantId, id],
    );
    expect(log.rows.map((r) => r.action)).toEqual([
      'survey.create',
      'survey.publish',
    ]);
  });

  it('ikinci yayın aynı görünümü döner, satırları ikilemez; yayındaki taslak kaydedilemez', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    expect(await satirSayilari(id)).toEqual({ bolum: 2, soru: 3 });
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.1'))
      .expect(409);
  });

  it('eksik anket 422 SURVEY_INVALID; hiçbir satır yazılmaz', async () => {
    const oturum = await giris(ANKETCI);
    const bos = await olustur(oturum);
    const r1 = await sunucu
      .post(`/api/surveys/${bos}/publish`)
      .set('Cookie', oturum)
      .expect(422);
    expect(r1.body).toEqual({
      code: 'SURVEY_INVALID',
      fields: { issue: 'NO_QUESTIONS', count: '1' },
    });

    const eksik = await hazirAnket(oturum, {
      sections: [
        {
          id: 's1',
          title: 'G',
          questions: [{ id: 'q1', type: 'single', text: '', options: [] }],
        },
      ],
    });
    const r2 = await sunucu
      .post(`/api/surveys/${eksik}/publish`)
      .set('Cookie', oturum)
      .expect(422);
    expect(r2.body.fields).toEqual({ issue: 'TEXT_EMPTY', count: '2' });
    expect(await satirSayilari(eksik)).toEqual({ bolum: 0, soru: 0 });
  });

  it('eşik 5 altı, teknik tavan üstü ya da kurum alt sınırının altı 422 THRESHOLD_RANGE; 5 üstü serbest', async () => {
    const oturum = await giris(ANKETCI);
    // Karar (18 Kasım): üst sınır yok; 25 kişilik eşik yayınlanabilir.
    const serbest = await hazirAnket(oturum, {
      settings: { ...HAZIR_AYAR, threshold: 25, refreshEvery: 25 },
    });
    await sunucu
      .post(`/api/surveys/${serbest}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    const yuksek = await hazirAnket(oturum, {
      settings: { ...HAZIR_AYAR, threshold: 1001, refreshEvery: 1001 },
    });
    const r1 = await sunucu
      .post(`/api/surveys/${yuksek}/publish`)
      .set('Cookie', oturum)
      .expect(422);
    expect(r1.body.fields.issue).toBe('THRESHOLD_RANGE');

    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'privacy.min_group_floor', '7'::jsonb)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId],
    );
    try {
      const alt = await hazirAnket(oturum, {
        settings: { ...HAZIR_AYAR, threshold: 6, refreshEvery: 6 },
      });
      const r2 = await sunucu
        .post(`/api/surveys/${alt}/publish`)
        .set('Cookie', oturum)
        .expect(422);
      expect(r2.body.fields.issue).toBe('THRESHOLD_RANGE');
    } finally {
      await pool.query(
        `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'privacy.min_group_floor'`,
        [tenantId],
      );
    }
  });

  it('yeni sürümde aynı soru aynı soy kimliğini taşır; önceki sürüm emekliye ayrılır', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    await sunucu
      .post(`/api/surveys/${id}/new-version`)
      .set('Cookie', oturum)
      .expect(200);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', oturum)
      .expect(200);

    const soy = await pool.query(
      `SELECT v.no, v.state::text AS state, q.lineage_id::text AS lineage
         FROM survey.questions q JOIN survey.versions v ON v.id = q.version_id
        WHERE v.survey_id = $1 AND q.settings->>'id' = 'qa' ORDER BY v.no`,
      [id],
    );
    expect(soy.rows.map((r) => [r.no, r.state])).toEqual([
      [1, 'retired'],
      [2, 'published'],
    ]);
    expect(soy.rows[0].lineage).toBe(soy.rows[1].lineage);
  });

  it('yeni sürüm: v2 taslağı yayındaki içerikle açılır, eski etag reddedilir, ikinci çağrı aynı taslağı döner', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    const v2 = await sunucu
      .post(`/api/surveys/${id}/new-version`)
      .set('Cookie', oturum)
      .expect(200);
    expect(v2.body).toMatchObject({
      version: 2,
      published: false,
      etag: '2.0',
      status: 'scheduled',
    });
    expect(v2.body.sections).toHaveLength(2);

    const tekrar = await sunucu
      .post(`/api/surveys/${id}/new-version`)
      .set('Cookie', oturum)
      .expect(200);
    expect(tekrar.body.version).toBe(2);
    const surumler = await pool.query(
      `SELECT no, state::text AS state, parent_version_id IS NOT NULL AS ebeveyn FROM survey.versions WHERE survey_id = $1 ORDER BY no`,
      [id],
    );
    expect(surumler.rows).toEqual([
      { no: 1, state: 'published', ebeveyn: false },
      { no: 2, state: 'draft', ebeveyn: true },
    ]);

    // v1'den kalma pencere: etag "1.1" artık geçersiz.
    const eski = await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('1.1'))
      .expect(409);
    expect(eski.body.code).toBe('SURVEY_CONFLICT');
    await sunucu
      .put(`/api/surveys/${id}/draft`)
      .set('Cookie', oturum)
      .send(taslak('2.0', { sections: TAM, settings: HAZIR_AYAR }))
      .expect(200);
  });

  it('aynı anda iki "yeni sürüm" isteği tek taslak açar', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', oturum)
      .expect(200);
    const [a, b] = await Promise.all([
      sunucu.post(`/api/surveys/${id}/new-version`).set('Cookie', oturum),
      sunucu.post(`/api/surveys/${id}/new-version`).set('Cookie', oturum),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.body.version, b.body.version]).toEqual([2, 2]);
    const n = await pool.query(
      `SELECT count(*)::int AS n FROM survey.versions WHERE survey_id = $1 AND state = 'draft'`,
      [id],
    );
    expect(n.rows[0].n).toBe(1);
  });

  it('başkasının anketi 404; izinsiz 403', async () => {
    const oturum = await giris(ANKETCI);
    const id = await hazirAnket(oturum);
    const diger = await giris(DIGER);
    const okur = await giris(OKUR);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', diger)
      .expect(404);
    await sunucu
      .post(`/api/surveys/${id}/publish`)
      .set('Cookie', okur)
      .expect(403);
  });
});
