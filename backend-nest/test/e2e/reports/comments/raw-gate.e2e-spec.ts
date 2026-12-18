// Yorum sekmesi: ham yorum kapısı (izin, 2FA, gerekçe, step-up) ve denetim kaydı.
import { describe, expect, it } from 'vitest';
import {
  GIZLI,
  HAMCI,
  SAHIP,
  giris,
  hamciId,
  kayitlar,
  pool,
  sunucu,
  totpliGiris,
  yol,
  ortamiKur,
} from './ortam.js';

ortamiKur('ham');

describe('Ham yorum kapısı', () => {
  it('izinsiz: ham liste ve tek yorum 403, deneme kayda yazılır', async () => {
    const c = await giris(SAHIP);
    const id = (await sunucu.get(yol('/comments')).set('Cookie', c)).body
      .items[0].id;
    await sunucu
      .get(yol('/comments?raw=1&justification=denetim'))
      .set('Cookie', c)
      .expect(403);
    await sunucu
      .post(yol(`/comments/${id}/raw`))
      .set('Cookie', c)
      .send({ justification: 'denetim' })
      .expect(403);
    const k = (await kayitlar()).slice(-2);
    expect(k.map((x) => [x.action, x.meta.result, x.meta.reason])).toEqual([
      ['report.rawCommentsExported', 'denied', 'no_permission'],
      ['report.rawCommentOpened', 'denied', 'no_permission'],
    ]);
  });

  it('2FA kurulu değilse TOTP_REQUIRED', async () => {
    const c = await giris(HAMCI);
    const r = await sunucu
      .get(yol('/comments?raw=1&justification=x'))
      .set('Cookie', c)
      .expect(403);
    expect(r.body.code).toBe('TOTP_REQUIRED');
  });

  it('gerekçesiz 422, kod eskiyse STEPUP_REQUIRED, sonra açılır; kayıtta gerekçe var, ham metin yok', async () => {
    const c = await totpliGiris();
    const liste = (await sunucu.get(yol('/comments')).set('Cookie', c)).body;
    const id = liste.items.find((x: { masked: boolean }) => x.masked).id;

    const bos = await sunucu
      .post(yol(`/comments/${id}/raw`))
      .set('Cookie', c)
      .send({ justification: '   ' })
      .expect(422);
    expect(bos.body.code).toBe('VALIDATION');

    await pool.query(
      `UPDATE iam.sessions SET stepup_at = now() - interval '10 minutes' WHERE id = $1`,
      [c.split('=')[1]],
    );
    const eski = await sunucu
      .post(yol(`/comments/${id}/raw`))
      .set('Cookie', c)
      .send({ justification: 'Şikâyet incelemesi' })
      .expect(403);
    expect(eski.body.code).toBe('STEPUP_REQUIRED');

    await pool.query(
      `UPDATE iam.sessions SET stepup_at = now() WHERE id = $1`,
      [c.split('=')[1]],
    );
    const acik = await sunucu
      .post(yol(`/comments/${id}/raw`))
      .set('Cookie', c)
      .send({ justification: 'Şikâyet incelemesi' })
      .expect(200);
    expect(acik.body).toEqual({ text: GIZLI });

    const ham = (
      await sunucu
        .get(yol('/comments?raw=1&justification=Dışa aktarma'))
        .set('Cookie', c)
        .expect(200)
    ).body;
    expect(ham.items.map((x: { text: string }) => x.text)).toContain(GIZLI);
    expect(ham.items.every((x: { masked: boolean }) => !x.masked)).toBe(true);

    const k = (await kayitlar()).filter((x) => x.actor === hamciId).slice(-2);
    expect(k).toEqual([
      {
        action: 'report.rawCommentOpened',
        actor: hamciId,
        meta: {
          comment: id,
          questionId: 'uzun',
          justification: 'Şikâyet incelemesi',
        },
      },
      {
        action: 'report.rawCommentsExported',
        actor: hamciId,
        meta: { questionId: 'uzun', count: 6, justification: 'Dışa aktarma' },
      },
    ]);
    expect(JSON.stringify(await kayitlar())).not.toContain('Ahmet');

    // Kapıdan geçmiş ama bilinmeyen yorum: 404, kayda yazılmaz
    const sayi = (await kayitlar()).length;
    await sunucu
      .post(yol('/comments/yokyokyokyokyokyokyoky/raw'))
      .set('Cookie', c)
      .send({ justification: 'x' })
      .expect(404);
    expect((await kayitlar()).length).toBe(sayi);
  });
});
