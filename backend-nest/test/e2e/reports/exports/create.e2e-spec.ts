// Dışa aktarma: iş oluşturma (Excel), izin ve kilit denetimleri, iş sorgulama.
import { describe, expect, it } from 'vitest';
import {
  GORUR,
  anonim,
  isimli,
  oturum,
  sunucu,
  olustur,
  sonKayit,
  giris,
  ortamiKur,
} from './ortam.js';

ortamiKur('olustur');

describe('Dışa aktarma işi oluşturma', () => {
  it('izin yoksa 403; kilitli raporda 409; geçersiz parça 400', async () => {
    const c = await giris(GORUR);
    await olustur(isimli, { format: 'xlsx', parts: ['summary'] }, 403, c);
    expect(
      (await olustur(anonim, { format: 'xlsx', parts: ['summary'] }, 409)).code,
    ).toBe('REPORT_LOCKED');
    await olustur(isimli, { format: 'xlsx', parts: ['hepsi'] }, 400);
    await olustur(isimli, { format: 'docx', parts: ['summary'] }, 400);
  });

  it('düz Excel: iş hemen hazır, kayıt ve denetim satırı var', async () => {
    const j = await olustur(isimli, {
      format: 'xlsx',
      parts: ['summary', 'questions', 'summary'],
      waveId: null,
    });
    expect(j).toEqual({
      id: expect.stringMatching(/^\d+$/),
      status: 'ready',
      format: 'xlsx',
      fileName: expect.stringMatching(
        /^Yıllık-Memnuniyet_\d{4}-\d{2}-\d{2}\.xlsx$/,
      ),
      parts: ['summary', 'questions'],
      waveId: null,
      surveyId: String(isimli),
      raw: false,
    });
    expect(await sonKayit()).toMatchObject({
      meta: { export: j.id, format: 'xlsx', parts: ['summary', 'questions'] },
    });
    const g = await sunucu
      .get(`/api/reports/exports/${j.id}`)
      .set('Cookie', oturum.aktaran!)
      .expect(200);
    expect(g.body).toEqual(j);
  });
});

describe('Dışa aktarma işi sorgulama', () => {
  it('başkasının işi ve geçersiz kimlik 404', async () => {
    const j = await olustur(isimli, { format: 'pdf', parts: ['summary'] });
    await sunucu
      .get(`/api/reports/exports/${j.id}`)
      .set('Cookie', oturum.baska!)
      .expect(404);
    await sunucu
      .get('/api/reports/exports/abc')
      .set('Cookie', oturum.aktaran!)
      .expect(404);
  });
});
