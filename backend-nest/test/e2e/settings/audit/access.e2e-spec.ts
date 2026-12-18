// İşlem günlüğü erişimi: oturum şartı, yönetici kapsamı ve kendi işlemleri süzgeci.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YONETICI,
  adminId,
  giris,
  kayit,
  ortamiKur,
  sunucu,
  yoneticiId,
} from './ortam.js';

ortamiKur('access');

describe('işlem günlüğü erişimi', () => {
  it('oturumsuz 401', async () => {
    const res = await sunucu.get('/api/audit').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('admin olmayan YALNIZ kendi işlemlerini görür, IP almaz', async () => {
    const oturum = await giris(YONETICI);
    const baskasinin = await kayit({
      actorId: adminId,
      action: 'person.update',
      ip: '10.0.0.9',
    });
    const kendisinin = await kayit({
      actorId: yoneticiId,
      action: 'person.update',
      ip: '10.0.0.9',
    });

    const res = await sunucu
      .get('/api/audit')
      .set('Cookie', oturum)
      .expect(200);
    const kimlikler = res.body.items.map((x: { id: string }) => x.id);
    expect(kimlikler).toContain(kendisinin);
    expect(kimlikler).not.toContain(baskasinin);
    expect(res.body.showIp).toBe(false);
    expect(res.body.items[0]).not.toHaveProperty('ip');
    // Kullanıcı süzgeci listesi yalnız adminde dolu.
    expect(res.body.users).toEqual([]);

    // Süzgeci kaldırmayı denemek işe yaramaz: sunucu zorluyor.
    const zorlama = await sunucu
      .get(`/api/audit?userId=${adminId}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(zorlama.body.items.map((x: { id: string }) => x.id)).not.toContain(
      baskasinin,
    );
  });

  it('başkasının kaydının ayrıntısı admin olmayana 404', async () => {
    const oturum = await giris(YONETICI);
    const baskasinin = await kayit({
      actorId: adminId,
      action: 'person.update',
    });

    const res = await sunucu
      .get(`/api/audit/${baskasinin}`)
      .set('Cookie', oturum)
      .expect(404);
    expect(res.body.code).toBe('AUDIT_NOT_FOUND');
  });

  it('mine=1 adminde yalnız kendi işlemlerini bırakır', async () => {
    const oturum = await giris(ADMIN);
    const baskasinin = await kayit({
      actorId: yoneticiId,
      action: 'person.update',
    });
    const kendisinin = await kayit({
      actorId: adminId,
      action: 'person.update',
    });

    const hepsi = await sunucu
      .get('/api/audit')
      .set('Cookie', oturum)
      .expect(200);
    expect(hepsi.body.items.map((x: { id: string }) => x.id)).toContain(
      baskasinin,
    );

    const res = await sunucu
      .get('/api/audit?mine=1')
      .set('Cookie', oturum)
      .expect(200);
    const kimlikler = res.body.items.map((x: { id: string }) => x.id);
    expect(kimlikler).toContain(kendisinin);
    expect(kimlikler).not.toContain(baskasinin);
  });
});
