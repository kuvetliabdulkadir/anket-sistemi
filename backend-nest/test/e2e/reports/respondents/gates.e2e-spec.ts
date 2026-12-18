// Kişi ve soru dökümü: kapılar (anonim anket, izin, gerekçe, 2FA) ve soru bazlı döküm.
import { describe, expect, it } from 'vitest';
import {
  G,
  GORUR,
  anonim,
  al,
  giris,
  isimli,
  kayitlar,
  oturum,
  pool,
  ortamiKur,
} from './ortam.js';

ortamiKur('kapilar');

describe('Döküm kapıları', () => {
  it('anonim ankette 409 REPORT_ANONYMOUS; kayda yazılmaz', async () => {
    const once = (await kayitlar()).length;
    expect((await al(`${anonim}/respondents?${G}`, 409)).code).toBe(
      'REPORT_ANONYMOUS',
    );
    await al(`${anonim}/questions/anon/respondents?${G}`, 409);
    expect((await kayitlar()).length).toBe(once);
  });

  it('izinsiz 403 ve deneme kaydı', async () => {
    const c = await giris(GORUR);
    await al(`${isimli}/respondents?${G}`, 403, c);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toMatchObject({
      action: 'report.respondentListOpened',
      meta: { result: 'denied', reason: 'no_permission' },
    });
  });

  it('gerekçesiz 422; kod eskiyse STEPUP_REQUIRED', async () => {
    expect((await al(`${isimli}/respondents`, 422)).code).toBe('VALIDATION');
    await pool.query(
      `UPDATE iam.sessions SET stepup_at = now() - interval '10 minutes' WHERE id = $1`,
      [oturum.split('=')[1]],
    );
    expect((await al(`${isimli}/respondents?${G}`, 403)).code).toBe(
      'STEPUP_REQUIRED',
    );
  });
});

describe('Soru dökümü', () => {
  it('seçim: seçenek → kişiler; ölçek: boş geçen ayrı', async () => {
    const s = await al(`${isimli}/questions/secim/respondents?${G}`);
    expect(
      s.groups.map((g: { label: string; people: { name: string }[] }) => [
        g.label,
        g.people.map((p) => p.name),
      ]),
    ).toEqual([
      ['Memnun', ['Çağrı Test', 'Zeynep Test']],
      ['Değil', ['Ali Test']],
    ]);
    const p = await al(`${isimli}/questions/puan/respondents?${G}`);
    expect(p.groups.map((g: { label: string }) => g.label)).toEqual([
      '4 — İyi',
      '5 — Çok iyi',
    ]);
    expect(p.skipped.map((x: { name: string }) => x.name)).toEqual([
      'Ali Test',
    ]);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toMatchObject({
      action: 'report.questionRespondentsOpened',
      meta: { questionId: 'puan' },
    });
  });

  it('açık uçlu ya da bilinmeyen soru 404', async () => {
    await al(`${isimli}/questions/metin/respondents?${G}`, 404);
    await al(`${isimli}/questions/yok/respondents?${G}`, 404);
  });
});
