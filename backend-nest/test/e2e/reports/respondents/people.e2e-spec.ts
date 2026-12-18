// Kişi dökümü: liste, kişinin cevapları, döküm tablosu ve ham tablo izni.
import { describe, expect, it } from 'vitest';
import {
  ASIL,
  G,
  al,
  dokumcuId,
  isimli,
  kayitlar,
  pool,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('kisiler');

describe('Kişi dökümü', () => {
  it('liste ada göre (Türkçe), arama, açılış bir kez kaydedilir', async () => {
    const once = (await kayitlar()).length;
    const b = await al(`${isimli}/respondents?${G}`);
    expect(b.items.map((x: { name: string }) => x.name)).toEqual([
      'Ali Test',
      'Çağrı Test',
      'Zeynep Test',
    ]);
    expect(b.items[0]).toMatchObject({
      unit: 'Satış',
      personType: 'employee',
      wave: 'Kasım',
      completedAt: '2026-11-18T09:02:00.000Z',
    });
    expect(b).toMatchObject({ total: 3, pageSize: 20 });
    const ara = await al(`${isimli}/respondents?q=%C3%A7a%C4%9Fr%C4%B1&${G}`);
    expect(ara.items.map((x: { name: string }) => x.name)).toEqual([
      'Çağrı Test',
    ]);
    expect((await kayitlar()).length).toBe(once + 1);
  });

  it('kişinin cevapları: okunur satırlar, maskeli metin, koşullu soru gösterilmedi', async () => {
    const z = (await al(`${isimli}/respondents?q=zeynep&${G}`)).items[0];
    const b = await al(`${isimli}/respondents/${z.id}?${G}`);
    expect(b).toMatchObject({ name: 'Zeynep Test', unit: 'Satış' });
    expect(
      b.answers.map(
        (a: { questionId: string; shown: boolean; answer: unknown }) => [
          a.questionId,
          a.shown,
          a.answer,
        ],
      ),
    ).toEqual([
      ['secim', true, ['Memnun']],
      ['puan', true, ['5 — Çok iyi']],
      ['metin', true, ['[isim gizlendi] yardımcı oldu']],
      ['kosullu', false, null],
    ]);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toEqual({
      action: 'report.respondentAnswersOpened',
      actor: dokumcuId,
      meta: { respondent: z.id, justification: 'Performans görüşmesi' },
    });
    await al(`${isimli}/respondents/yok?${G}`, 404);
  });

  it('tablo: ham metin ayrıca ham yorum izni ister; kayıtta ad ve metin yok', async () => {
    const m = await al(`${isimli}/respondent-table?${G}`);
    expect(m.questions.map((q: { no: number }) => q.no)).toEqual([1, 2, 3, 4]);
    expect(
      m.rows.find((r: { name: string }) => r.name === 'Ali Test').answers,
    ).toEqual(['Değil', null, null, null]);
    const h = await al(`${isimli}/respondent-table?raw=1&${G}`);
    expect(
      h.rows.find((r: { name: string }) => r.name === 'Zeynep Test').answers[2],
    ).toBe(ASIL);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toMatchObject({
      action: 'report.respondentTableExported',
      meta: { count: 3, raw: true },
    });
    const hepsi = JSON.stringify(await kayitlar());
    expect(hepsi).not.toContain('Mehmet');
    expect(hepsi).not.toContain('Zeynep');
  });
});

describe('Ham tablo izni', () => {
  it('ham yorum izni yoksa ham tablo 403 ve ret kaydı; maskeli tablo açılır', async () => {
    const izin = `SELECT id FROM iam.permissions WHERE name='report.rawComments'`;
    const rol = `SELECT id FROM iam.roles WHERE tenant_id=$1 AND name='E2E Döküm'`;
    await pool.query(
      `DELETE FROM iam.role_permissions WHERE role_id=(${rol}) AND permission_id=(${izin})`,
      [tenantId],
    );
    try {
      await al(`${isimli}/respondent-table?raw=1&${G}`, 403);
      const [son] = (await kayitlar()).slice(-1);
      expect(son).toMatchObject({
        action: 'report.respondentTableExported',
        meta: { result: 'denied', reason: 'no_permission' },
      });
      await al(`${isimli}/respondent-table?${G}`);
    } finally {
      await pool.query(
        `INSERT INTO iam.role_permissions (role_id, permission_id) SELECT (${rol}), (${izin})`,
        [tenantId],
      );
    }
  });
});
