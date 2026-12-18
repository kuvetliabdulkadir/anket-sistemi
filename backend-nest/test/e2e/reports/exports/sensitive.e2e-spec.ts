// Dışa aktarma: kişi sayfası ve ham yorum (gerekçe, 2FA, ret kaydı).
import { describe, expect, it } from 'vitest';
import {
  isimli,
  kimlik,
  oturum,
  pool,
  olustur,
  sonKayit,
  ortamiKur,
} from './ortam.js';

ortamiKur('hassas');

describe('Kişi sayfası ve ham yorum dışa aktarımı', () => {
  it("kişi sayfası: PDF'te 403; gerekçesiz 422; gerekçeyle kayıtta gerekçe", async () => {
    await olustur(isimli, { format: 'pdf', parts: ['respondents'] }, 403);
    expect(
      (await olustur(isimli, { format: 'xlsx', parts: ['respondents'] }, 422))
        .code,
    ).toBe('VALIDATION');
    const j = await olustur(isimli, {
      format: 'xlsx',
      parts: ['summary', 'respondents'],
      justification: 'Yıl sonu değerlendirmesi',
    });
    expect(j.status).toBe('ready');
    expect((await sonKayit())!.meta).toMatchObject({
      export: j.id,
      justification: 'Yıl sonu değerlendirmesi',
    });
  });

  it('kişi sayfası izni olmayan: 403 ve ret kaydı', async () => {
    await olustur(
      isimli,
      { format: 'xlsx', parts: ['respondents'], justification: 'x' },
      403,
      oturum.baska,
    );
    expect((await sonKayit())!.meta).toMatchObject({
      result: 'denied',
      reason: 'no_permission',
    });
  });

  it('ham: kod eskiyse STEPUP_REQUIRED; geçerse raw=true kaydı', async () => {
    await pool.query(
      `UPDATE iam.sessions SET stepup_at = now() - interval '10 minutes', code_stepup_at = now() - interval '10 minutes' WHERE id = $1`,
      [oturum.aktaran!.split('=')[1]],
    );
    const govde = {
      format: 'pdf',
      parts: ['comments'],
      raw: true,
      justification: 'Şikâyet',
    };
    expect((await olustur(isimli, govde, 403)).code).toBe('STEPUP_REQUIRED');
    // Yalnız girişteki kod taze (stepup_at): indirme için sayılmaz
    await pool.query(
      `UPDATE iam.sessions SET stepup_at = now() WHERE id = $1`,
      [oturum.aktaran!.split('=')[1]],
    );
    expect((await olustur(isimli, govde, 403)).code).toBe('STEPUP_REQUIRED');
    expect(
      (
        await olustur(
          isimli,
          { format: 'xlsx', parts: ['respondents'], justification: 'x' },
          403,
        )
      ).code,
    ).toBe('STEPUP_REQUIRED');
    // Kod penceresinden girilen kod (code_stepup_at) geçirir
    await pool.query(
      `UPDATE iam.sessions SET code_stepup_at = now() WHERE id = $1`,
      [oturum.aktaran!.split('=')[1]],
    );
    const j = await olustur(isimli, govde);
    expect(j.raw).toBe(true);
    const satir = (
      await pool.query(
        `SELECT raw, parts, requested_by::text AS kim FROM report.exports WHERE id=$1`,
        [j.id],
      )
    ).rows[0];
    expect(satir).toEqual({
      raw: true,
      parts: ['comments'],
      kim: kimlik.aktaran,
    });
    expect((await sonKayit())!.meta).toMatchObject({ raw: true });
  });

  it('ham yorum izni olmayan: 403', async () => {
    await olustur(
      isimli,
      { format: 'pdf', parts: ['comments'], raw: true, justification: 'x' },
      403,
      oturum.baska,
    );
  });
});
