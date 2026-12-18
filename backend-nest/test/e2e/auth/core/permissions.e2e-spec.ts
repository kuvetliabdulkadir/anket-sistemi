// İzin kontrolü ve izin kataloğu (gerçek uygulama, gerçek PostgreSQL).
import { describe, expect, it } from 'vitest';
import { ADMIN, KULLANICI, giris, ortamiKur, sunucu } from './ortam.js';

ortamiKur('permissions');

describe('izin kontrolü (gerçek istek)', () => {
  it('izni olan kullanıcı geçer', async () => {
    const c = await giris(KULLANICI);
    await sunucu.get('/api/__e2e/normal').set('Cookie', c).expect(200);
  });

  it('izni olmayan kullanıcı FORBIDDEN alır', async () => {
    const c = await giris(KULLANICI);
    const res = await sunucu
      .get('/api/__e2e/cokizin')
      .set('Cookie', c)
      .expect(403);
    expect(res.body).toMatchObject({
      code: 'FORBIDDEN',
      fields: { permission: 'units.manage' },
    });
  });

  it('hassas izinde TOTP kurulu değilse TOTP_REQUIRED', async () => {
    // Süper adminin bütün izinleri var ama TOTP'si yok.
    const c = await giris(ADMIN);
    const res = await sunucu
      .get('/api/__e2e/hassas')
      .set('Cookie', c)
      .expect(403);
    expect(res.body).toMatchObject({
      code: 'TOTP_REQUIRED',
      fields: { permission: 'people.revealPhone' },
    });
  });

  it('hassas olmayan izinde TOTP istenmez', async () => {
    const c = await giris(ADMIN);
    await sunucu.get('/api/__e2e/normal').set('Cookie', c).expect(200);
  });

  it('oturumsuz izinli uç 401 alır (önce kimlik, sonra yetki)', async () => {
    await sunucu.get('/api/__e2e/normal').expect(401);
  });
});

describe('izin kataloğu', () => {
  it('admin kataloğu görür', async () => {
    const c = await giris(ADMIN);
    const res = await sunucu
      .get('/api/permissions/catalog')
      .set('Cookie', c)
      .expect(200);
    const kodlar = res.body.groups.flatMap((g: { perms: { code: string }[] }) =>
      g.perms.map((p) => p.code),
    );
    expect(kodlar).toContain('report.view');
    expect(res.body.groups.map((g: { id: string }) => g.id)).toEqual([
      'survey',
      'dispatch',
      'report',
      'action', // Faz 6
      'directory',
      'org',
      'settings',
    ]);
  });

  it('admin olmayan kullanıcı kataloğu görmez', async () => {
    const c = await giris(KULLANICI);
    await sunucu.get('/api/permissions/catalog').set('Cookie', c).expect(403);
  });
});
