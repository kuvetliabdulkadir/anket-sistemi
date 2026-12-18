// Logo yükleme kuralları ve girişsiz herkese açık marka uçları (logo, koyu logo, şirket adı).
// Marka uçları ilk kurumu okur; ortak değerler birbirini bozmasın diye aynı dosyada, sırayla koşar.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  genel,
  giris,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from '../ortam.js';

ortamiKur('logo');

describe('logo ve marka', () => {
  it('logo değeri denetime yazılmaz, yalnız dolu/boş bilgisi geçer', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: 'data:image/png;base64,AAAA' }))
      .expect(200);

    const kayit = await pool.query<{
      meta: { diff: { field: string; after: string }[] };
    }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'setting.general'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    const logo = kayit.rows[0]!.meta.diff.find((d) => d.field === 'logo');
    expect(logo).toEqual({ field: 'logo', before: 'boş', after: 'dolu' });
  });

  it('2 MB açık + koyu logo (data: URL) birlikte kaydedilir, sınırı aşan reddedilir', async () => {
    const oturum = await giris(ADMIN);
    // Panelin kabul ettiği en büyük dosya: 2 MB → base64; iki logo tek gövdede (~5,6 MB)
    const buyuk =
      'data:image/png;base64,' +
      Buffer.alloc(2 * 1024 * 1024, 1).toString('base64');
    const r = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: buyuk, logoDark: buyuk }))
      .expect(200);
    expect(r.body.logoDark).toBe(buyuk);
    // logoDark gönderilmezse eski değer kalır
    const r2 = await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: null }))
      .expect(200);
    expect(r2.body.logoDark).toBe(buyuk);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logoDark: null }))
      .expect(200);
    const fazla = 'data:image/png;base64,' + 'A'.repeat(2_800_000);
    await sunucu
      .put('/api/settings/general')
      .set('Cookie', oturum)
      .send(genel({ logo: fazla }))
      .expect(400);
  });

  it('PNG/SVG dışı logo sunucuda da reddedilir', async () => {
    const oturum = await giris(ADMIN);
    for (const logo of [
      'data:text/html;base64,PGI+',
      'data:image/svg+xml,<svg onload=alert(1)>',
      'data:image/svg+xml;base64,' +
        Buffer.from('<svg><script/></svg>').toString('base64'),
      'https://x.com/a.png',
    ]) {
      await sunucu
        .put('/api/settings/general')
        .set('Cookie', oturum)
        .send(genel({ logo }))
        .expect(400);
      await sunucu
        .put('/api/settings/general')
        .set('Cookie', oturum)
        .send(genel({ logoDark: logo }))
        .expect(400);
    }
  });

  it('GET /api/branding/logo: girişsiz, ilk kurumun logosu; yoksa 404', async () => {
    // Uç ilk kurumu okur (tek kurumlu kurulum); o kurumun değeri saklanıp sonda geri yazılır.
    const ilk = (
      await pool.query<{ id: string }>(
        'SELECT id FROM sys.tenants ORDER BY id LIMIT 1',
      )
    ).rows[0]!.id;
    const eski = await pool.query(
      "SELECT value FROM sys.settings WHERE tenant_id = $1 AND key = 'general.logo'",
      [ilk],
    );
    const yaz = (v: unknown) =>
      pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.logo', $2::jsonb)
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [ilk, JSON.stringify(v)],
      );
    try {
      await yaz(null);
      await sunucu.get('/api/branding/logo').expect(404);

      const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
      await yaz(
        'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'),
      );
      const r = await sunucu.get('/api/branding/logo').expect(200);
      expect(r.headers['content-type']).toContain('image/svg+xml');
      expect(r.headers['content-security-policy']).toContain('sandbox');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      // Değişmediyse 304
      await sunucu
        .get('/api/branding/logo')
        .set('If-None-Match', r.headers.etag!)
        .expect(304);
    } finally {
      if (eski.rows[0]) await yaz(eski.rows[0].value);
      else
        await pool.query(
          "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.logo'",
          [ilk],
        );
    }
  });

  it('GET /api/branding/logo-dark: koyu logo ayrı anahtardan; yoksa 404, hasLogoDark ona göre', async () => {
    const ilk = (
      await pool.query<{ id: string }>(
        'SELECT id FROM sys.tenants ORDER BY id LIMIT 1',
      )
    ).rows[0]!.id;
    const eski = await pool.query(
      "SELECT value FROM sys.settings WHERE tenant_id = $1 AND key = 'general.logo_dark'",
      [ilk],
    );
    const yaz = (v: unknown) =>
      pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.logo_dark', $2::jsonb)
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [ilk, JSON.stringify(v)],
      );
    try {
      await yaz(null);
      await sunucu.get('/api/branding/logo-dark').expect(404);
      expect(
        (await sunucu.get('/api/branding').expect(200)).body.hasLogoDark,
      ).toBe(false);

      const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
      await yaz(
        'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'),
      );
      const r = await sunucu.get('/api/branding/logo-dark').expect(200);
      expect(r.headers['content-type']).toContain('image/svg+xml');
      expect(r.headers['content-security-policy']).toContain('sandbox');
      expect(
        (await sunucu.get('/api/branding').expect(200)).body.hasLogoDark,
      ).toBe(true);
    } finally {
      if (eski.rows[0]) await yaz(eski.rows[0].value);
      else
        await pool.query(
          "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.logo_dark'",
          [ilk],
        );
    }
  });

  it('GET /api/branding: girişsiz, ilk kurumun şirket adı; yoksa boş', async () => {
    const ilk = (
      await pool.query<{ id: string }>(
        'SELECT id FROM sys.tenants ORDER BY id LIMIT 1',
      )
    ).rows[0]!.id;
    const eski = await pool.query(
      "SELECT value FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'",
      [ilk],
    );
    try {
      await pool.query(
        "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'",
        [ilk],
      );
      expect((await sunucu.get('/api/branding').expect(200)).body).toEqual({
        companyName: '',
        hasLogo: false,
        hasLogoDark: false,
      });
      await pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.company_name', '"Deneme A.Ş."')`,
        [ilk],
      );
      const r = await sunucu.get('/api/branding').expect(200);
      expect(r.body).toEqual({
        companyName: 'Deneme A.Ş.',
        hasLogo: false,
        hasLogoDark: false,
      });
      expect(r.headers['cache-control']).toBe('no-cache');
    } finally {
      await pool.query(
        "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'",
        [ilk],
      );
      if (eski.rows[0])
        await pool.query(
          `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.company_name', $2::jsonb)`,
          [ilk, JSON.stringify(eski.rows[0].value)],
        );
    }
  });
});
