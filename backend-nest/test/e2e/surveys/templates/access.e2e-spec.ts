// Anket şablonu görünürlüğü ve sahiplik yetkisi: gizli şablon, detay, herkese açma.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  BOLUMLER,
  DIGER,
  KAYDEDEN,
  anketKur,
  giris,
  kaydet,
  ortamiKur,
  sunucu,
} from './ortam.js';

ortamiKur('access');

describe('anket şablonu görünürlük ve yetki', () => {
  it('başkasının kişisel şablonu listede yok, açılamaz, değiştirilemez (404)', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Gizli Şablon')
    ).body.id as string;
    const diger = await giris(DIGER);
    expect(
      (await sunucu.get('/api/templates').set('Cookie', diger).expect(200))
        .body,
    ).toEqual([]);
    expect(
      (
        await sunucu
          .get(`/api/templates/${tpl}`)
          .set('Cookie', diger)
          .expect(404)
      ).body.code,
    ).toBe('TEMPLATE_NOT_FOUND');
    await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', diger)
      .send({ name: 'X', description: '', categoryId: null })
      .expect(404);
    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', diger)
      .expect(404);
  });

  it('detay içeriği taşır: bölümler, karşılama metni, ayarlar', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (await kaydet(kaydeden, await anketKur(kaydeden), 'Detaylı'))
      .body.id as string;
    const res = await sunucu
      .get(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .expect(200);
    expect(res.body.sections).toEqual(BOLUMLER);
    expect(res.body.welcomeText).toBe('Şablon karşılaması');
    expect(res.body.settings).toMatchObject({ privacy: 'anonymous' });
  });

  // Paylaşım: sahibi "Herkese açık" / "Yalnız ben" seçer.
  // Herkese açığı yalnız sahibi düzenler; süper yönetici yalnız gizleyip silebilir.
  it('sahibi herkese açar; herkes görür ve kullanır ama yalnız sahibi düzenler', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Ortak Şablon')
    ).body.id as string;
    const acik = await sunucu
      .post(`/api/templates/${tpl}/promote`)
      .set('Cookie', kaydeden)
      .expect(200);
    expect(acik.body).toMatchObject({ scope: 'corporate', owned: true });
    expect(
      (
        await sunucu
          .post(`/api/templates/${tpl}/promote`)
          .set('Cookie', kaydeden)
          .expect(409)
      ).body.code,
    ).toBe('TEMPLATE_STATE');

    const diger = await giris(DIGER);
    const liste = await sunucu
      .get('/api/templates')
      .set('Cookie', diger)
      .expect(200);
    expect(
      liste.body.map((t: { id: string; scope: string; owned: boolean }) => [
        t.id,
        t.scope,
        t.owned,
      ]),
    ).toEqual([[tpl, 'corporate', false]]);
    const govde = {
      name: 'Ortak Şablon v2',
      description: 'Yeni',
      categoryId: null,
    };
    await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', diger)
      .send(govde)
      .expect(403);
    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', diger)
      .expect(403);
    await sunucu
      .post(`/api/templates/${tpl}/make-private`)
      .set('Cookie', diger)
      .expect(403);

    // Süper yönetici de başkasının herkese açık şablonunu düzenleyemez
    const admin = await giris(ADMIN);
    await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', admin)
      .send(govde)
      .expect(403);
    const duz = await sunucu
      .put(`/api/templates/${tpl}`)
      .set('Cookie', kaydeden)
      .send(govde)
      .expect(200);
    expect(duz.body).toMatchObject({
      name: 'Ortak Şablon v2',
      scope: 'corporate',
      owned: true,
    });
  });

  it('başkasının gizli şablonu süper yöneticiye de görünmez (404)', async () => {
    const kaydeden = await giris(KAYDEDEN);
    const tpl = (
      await kaydet(kaydeden, await anketKur(kaydeden), 'Benim Şablonum')
    ).body.id as string;
    const admin = await giris(ADMIN);
    expect(
      (await sunucu.get('/api/templates').set('Cookie', admin).expect(200))
        .body,
    ).toEqual([]);
    await sunucu
      .post(`/api/templates/${tpl}/make-private`)
      .set('Cookie', admin)
      .expect(404);
    await sunucu
      .delete(`/api/templates/${tpl}`)
      .set('Cookie', admin)
      .expect(404);
  });
});
