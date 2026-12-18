// Anket şablonu kaydetme: özet, yetki, ad çakışması.
// Sözleşme: frontend/packages/api/src/surveys.ts (templatesApi).
import { describe, expect, it } from 'vitest';
import {
  ANKETCI,
  DIGER,
  KAYDEDEN,
  anketKur,
  giris,
  kaydet,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('save');

describe('anket şablonu kaydetme', () => {
  it('kendi anketinden kişisel şablon: özet doğru, günlüğe yazılır', async () => {
    const oturum = await giris(KAYDEDEN);
    const res = await kaydet(
      oturum,
      await anketKur(oturum),
      '  Nabız   Anketi ',
    );
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Nabız Anketi',
      description: 'Açıklama',
      categoryId: null,
      scope: 'mine',
      owned: true,
      questionCount: 3,
      estimatedMinutes: 1,
      suggestedPrivacy: 'anonymous',
    });
    const log = await pool.query(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND subject_type='template' AND subject_id=$2`,
      [tenantId, res.body.id],
    );
    expect(log.rows.map((r) => r.action)).toEqual(['template.create']);
  });

  it('template.save izni yoksa 403; başkasının anketinden 404; boş ad 422', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const anket = await anketKur(kaydeden);
    const anketci = await giris(ANKETCI);
    expect(
      (await kaydet(anketci, await anketKur(anketci), 'Şablonum', 403)).body
        .code,
    ).toBe('FORBIDDEN');
    expect(
      (await kaydet(await giris(DIGER), anket, 'Şablonum', 404)).body.code,
    ).toBe('SURVEY_NOT_FOUND');
    expect((await kaydet(kaydeden, anket, '   ', 422)).body.code).toBe(
      'VALIDATION',
    );
  });

  it('kaydetme izni olmayan sahip şablonunu herkese açamaz ve düzenleyemez; gizleyip silebilir', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const t = (
      await kaydet(
        kaydeden,
        await anketKur(kaydeden),
        `İzinsiz Sahip ${Date.now()}`,
      )
    ).body.id as string;
    // Şablon izni olmayan kişiye geçer (ör. izni sonradan geri alındı)
    await pool.query(
      `UPDATE survey.templates SET created_by = (SELECT id FROM iam.users WHERE lower(email) = lower($2)) WHERE id = $1`,
      [t, ANKETCI],
    );
    const anketci = await giris(ANKETCI);
    expect(
      (
        await sunucu
          .post(`/api/templates/${t}/promote`)
          .set('Cookie', anketci)
          .expect(403)
      ).body.code,
    ).toBe('FORBIDDEN');
    await sunucu
      .put(`/api/templates/${t}`)
      .set('Cookie', anketci)
      .send({ name: 'Yeni ad', description: '', categoryId: null })
      .expect(403);
    await sunucu
      .delete(`/api/templates/${t}`)
      .set('Cookie', anketci)
      .expect(204);
  });

  it('aynı kapsamda aynı ad 409 (Türkçe harf duyarsız); başka kişinin kapsamında serbest', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const anket = await anketKur(kaydeden);
    await kaydet(kaydeden, anket, 'İK Nabız');
    expect((await kaydet(kaydeden, anket, 'ik nabız', 409)).body.code).toBe(
      'TEMPLATE_EXISTS',
    );
    const diger = await giris(DIGER);
    await kaydet(diger, await anketKur(diger), 'İK Nabız');
  });
});
