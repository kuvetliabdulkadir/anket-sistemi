// Soru bankası: kaydetme, tekrar, kapsam ve doğrulama.
// Sözleşme: frontend/packages/api/src/surveys.ts (libraryApi).
import { describe, expect, it } from 'vitest';
import {
  ANKETCI,
  DIGER,
  OKUR,
  SORU,
  giris,
  ortamiKur,
  pool,
  sunucu,
} from './ortam.js';

ortamiKur('question-bank');

describe('soru bankası', () => {
  it('kaydedilen soru sahibinin bankasında görünür; mantık saklanmaz, metin sadeleşir', async () => {
    const oturum = await giris(ANKETCI);
    const soru = {
      ...SORU,
      logic: { match: 'all', rules: [{ questionId: 'q0', op: 'answered' }] },
    };
    const res = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: soru })
      .expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      scope: 'mine',
      question: {
        id: 'q1',
        type: 'single',
        text: 'Ekibimle iyi çalışırım',
        required: true,
        options: SORU.options,
      },
    });
    const liste = await sunucu
      .get('/api/library')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body).toEqual([res.body]);
  });

  it('aynı soru ikinci kez kaydedilince yeni kayıt açılmaz (200, aynı kimlik)', async () => {
    const oturum = await giris(ANKETCI);
    const ilk = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: SORU })
      .expect(201);
    const ikinci = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: { ...SORU, id: 'q9', text: 'Ekibimle iyi çalışırım' } })
      .expect(200);
    expect(ikinci.body.id).toBe(ilk.body.id);
    expect(
      (await sunucu.get('/api/library').set('Cookie', oturum).expect(200)).body,
    ).toHaveLength(1);
  });

  it('başkasının sorusu görünmez; kurumsal (onaylı) soru herkese görünür ve önce gelir', async () => {
    const anketci = await giris(ANKETCI);
    const kendi = await sunucu
      .post('/api/library')
      .set('Cookie', anketci)
      .send({ question: SORU })
      .expect(201);
    const diger = await giris(DIGER);
    expect(
      (await sunucu.get('/api/library').set('Cookie', diger).expect(200)).body,
    ).toEqual([]);

    // Kurumsal yapma ucu yok (hazır içerik en sonda); onay doğrudan veritabanından
    await pool.query(
      'UPDATE survey.library_items SET is_approved = true WHERE id = $1',
      [kendi.body.id],
    );
    await sunucu
      .post('/api/library')
      .set('Cookie', diger)
      .send({ question: { ...SORU, text: 'Başka soru' } })
      .expect(201);
    const liste = await sunucu
      .get('/api/library')
      .set('Cookie', diger)
      .expect(200);
    expect(
      liste.body.map((x: { scope: string; question: { text: string } }) => [
        x.scope,
        x.question.text,
      ]),
    ).toEqual([
      ['corporate', 'Ekibimle iyi çalışırım'],
      ['mine', 'Başka soru'],
    ]);
  });

  it('izinsiz kaydedemez (403); bozuk soru 422 ve bozuk yerin yolu', async () => {
    const okur = await giris(OKUR);
    await sunucu.get('/api/library').set('Cookie', okur).expect(200);
    await sunucu
      .post('/api/library')
      .set('Cookie', okur)
      .send({ question: SORU })
      .expect(403);

    const oturum = await giris(ANKETCI);
    const tip = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: { ...SORU, type: 'slider' } })
      .expect(422);
    expect(tip.body).toMatchObject({
      code: 'VALIDATION',
      fields: { question: 'question.type' },
    });
    const bos = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: { ...SORU, text: '   ' } })
      .expect(422);
    expect(bos.body.fields).toEqual({ question: 'question.text' });
  });
});
