// Şablondan anket açma: içerik kopyalanır; başkasının kişisel şablonu açılamaz.
import { describe, expect, it } from 'vitest';
import {
  ANKETCI,
  BOLUMLER,
  DIGER,
  KAYDEDEN,
  anketKur,
  giris,
  kaydet,
  ortamiKur,
  sunucu,
} from './ortam.js';

ortamiKur('from-template');

describe('şablondan anket açma', () => {
  it('herkese açık şablondan anket: içerik kopyalanır; şablon silinince anket kalır', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Kopyalanacak')
    ).body.id as string;
    await sunucu
      .post(`/api/templates/${tpl}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);

    const anketci = await giris(ANKETCI);
    const yeni = await sunucu
      .post('/api/surveys')
      .set('Cookie', anketci)
      .send({
        title: 'Şablondan',
        categoryId: null,
        source: { kind: 'template', templateId: tpl },
      })
      .expect(201);
    const taslak = await sunucu
      .get(`/api/surveys/${yeni.body.id}`)
      .set('Cookie', anketci)
      .expect(200);
    expect(taslak.body.sections).toEqual(BOLUMLER);
    expect(taslak.body.welcomeText).toBe('Şablon karşılaması');

    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .expect(204);
    await sunucu
      .get(`/api/surveys/${yeni.body.id}`)
      .set('Cookie', anketci)
      .expect(200);
  });

  it('başkasının kişisel şablonundan anket açılamaz: 404 TEMPLATE_NOT_FOUND', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (await kaydet(kaydeden, await anketKur(kaydeden), 'Kişisel'))
      .body.id as string;
    const diger = await giris(DIGER);
    const res = await sunucu
      .post('/api/surveys')
      .set('Cookie', diger)
      .send({
        title: 'Deneme',
        categoryId: null,
        source: { kind: 'template', templateId: tpl },
      })
      .expect(404);
    expect(res.body.code).toBe('TEMPLATE_NOT_FOUND');
  });
});
