// Doldurma linkinin ilk açılışı ve aynı cihazda yeniden açılışı.

import { describe, expect, it } from 'vitest';
import {
  ac,
  bak,
  cihazCerezi,
  davet,
  ortamiKur,
  pool,
  q,
  tenantId,
} from './ortam.js';

ortamiKur('first-open');

describe('ilk açılış ve aynı cihaz', () => {
  it('ilk açılışta anket gelir, cihaz çerezi verilir (httpOnly, yalnız /api/f), link harcanır', async () => {
    const d = await davet();
    const res = await ac(d.token).expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.survey).toMatchObject({
      title: 'Doldurma Anketi',
      description: 'Hoş geldiniz',
      threshold: 7,
      showReview: true,
    });
    // Sorular da gelmeli (bölüm → soru, editör kimlikleriyle)
    expect(res.body.survey.sections).toEqual([
      {
        id: 's1',
        title: 'Bölüm',
        questions: [{ id: 'k1', type: 'scale', text: 'Memnun musunuz?' }],
      },
    ]);
    const satir = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((x) => x.startsWith('anket_fill='))!;
    expect(satir).toMatch(/HttpOnly/i);
    expect(satir).toMatch(/Path=\/api\/f/);
    expect(satir).toMatch(/SameSite=Strict/i);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    // Kişi bilgisi dönmez
    expect(JSON.stringify(res.body)).not.toMatch(/Gizli|4567/);
    const inv = await q(
      `SELECT token_ver, opened_at, progress_state FROM dist.invitations WHERE id=$1`,
      [d.id],
    );
    expect(inv).toMatchObject({ token_ver: 2, progress_state: 'opened' });
    expect(inv.opened_at).not.toBeNull();
  });

  it("logo konumu Ayarlar → Doldurma ekranı'ndan gelir", async () => {
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'fill.logo_position', '"center"')
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId],
    );
    try {
      const d = await davet();
      expect((await ac(d.token).expect(200)).body.logoPosition).toBe('center');
    } finally {
      await pool.query(
        `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'fill.logo_position'`,
        [tenantId],
      );
    }
  });

  it("destek iletişimi Ayarlar → Genel'den gelir; boşsa alan yok", async () => {
    const d = await davet();
    expect((await ac(d.token).expect(200)).body).not.toHaveProperty(
      'supportContact',
    );
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.support_contact', '"İK: 0212 000 00 00"')
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId],
    );
    try {
      const d2 = await davet();
      expect((await ac(d2.token).expect(200)).body.supportContact).toBe(
        'İK: 0212 000 00 00',
      );
    } finally {
      await pool.query(
        `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.support_contact'`,
        [tenantId],
      );
    }
  });

  it('GET taze linki bağlamaz (e-posta tarayıcısı): anket gelir, çerez yok, link harcanmaz, açıldı sayılmaz', async () => {
    const d = await davet();
    for (let i = 0; i < 3; i++) {
      const r = await bak(d.token).expect(200);
      expect(r.body.status).toBe('ok');
      expect(r.body.survey).toBeTruthy();
      expect(cihazCerezi(r)).toBeNull();
    }
    const satir = await pool.query(
      `SELECT progress_state::text AS p, opened_at FROM dist.invitations WHERE id=$1`,
      [d.id],
    );
    expect(satir.rows[0].opened_at).toBeNull();
    // Kişi "Başla"ya basınca bağ kurulur; sonra GET aynı cihazda devam eder, başka cihazda kilitli
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    expect(cerez).toBeTruthy();
    expect((await bak(d.token, cerez).expect(200)).body.status).toBe('ok');
    expect((await bak(d.token).expect(200)).body.status).toBe(
      'locked_elsewhere',
    );
  });

  it('aynı cihaz aynı linki yeniden açar: anket gelir, yeni çerez verilmez', async () => {
    const d = await davet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    const res = await ac(d.token, cerez).expect(200);
    expect(res.body.status).toBe('ok');
    expect(cihazCerezi(res)).toBeNull();
  });
});
