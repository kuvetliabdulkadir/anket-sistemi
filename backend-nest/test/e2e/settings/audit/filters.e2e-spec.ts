// İşlem günlüğü süzgeçleri: sonuç, kategori, tarih ve geçersiz değerler.
import { describe, expect, it } from 'vitest';
import { ADMIN, adminId, giris, kayit, ortamiKur, sunucu } from './ortam.js';

ortamiKur('filters');

describe('işlem günlüğü süzgeçleri', () => {
  it('reddedilen işlem denied olarak görünür ve sonuç süzgeci çalışır', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({
      actorId: adminId,
      action: 'phoneRevealed',
      meta: { result: 'denied', reason: 'no_permission' },
    });

    const red = await sunucu
      .get('/api/audit?result=denied')
      .set('Cookie', oturum)
      .expect(200);
    expect(
      red.body.items.find((x: { id: string }) => x.id === id)?.result,
    ).toBe('denied');

    const temiz = await sunucu
      .get('/api/audit?result=ok')
      .set('Cookie', oturum)
      .expect(200);
    expect(temiz.body.items.some((x: { id: string }) => x.id === id)).toBe(
      false,
    );
  });

  it('kategori ve tarih süzgeçleri', async () => {
    const oturum = await giris(ADMIN);
    const eski = await kayit({
      actorId: adminId,
      action: 'person.create',
      gunOnce: 30,
    });
    const yeni = await kayit({ actorId: adminId, action: 'auth.login' });

    const kimlik = await sunucu
      .get('/api/audit?category=login')
      .set('Cookie', oturum)
      .expect(200);
    const kimlikler = kimlik.body.items.map((x: { id: string }) => x.id);
    expect(kimlikler).toContain(yeni);
    expect(kimlikler).not.toContain(eski);

    const rehber = await sunucu
      .get('/api/audit?category=people')
      .set('Cookie', oturum)
      .expect(200);
    expect(rehber.body.items.map((x: { id: string }) => x.id)).toContain(eski);

    // Bugünden başlayan aralık 30 gün öncesini kapsamaz.
    const bugun = new Date().toISOString().slice(0, 10);
    const aralik = await sunucu
      .get(`/api/audit?from=${bugun}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(aralik.body.items.map((x: { id: string }) => x.id)).not.toContain(
      eski,
    );
  });

  it('geçersiz tarih ve kategori reddedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .get('/api/audit?from=13-11-2026')
      .set('Cookie', oturum)
      .expect(400);
    await sunucu
      .get('/api/audit?category=uydurma')
      .set('Cookie', oturum)
      .expect(400);
  });

  it('report.accessChanged yalnız Yetki, report.accessDenied yalnız Hassas süzgecinde çıkar', async () => {
    const oturum = await giris(ADMIN);
    const degisti = await kayit({
      actorId: adminId,
      action: 'report.accessChanged',
      subjectType: 'survey',
      subjectId: '999',
    });
    const red = await kayit({
      actorId: adminId,
      action: 'report.accessDenied',
      subjectType: 'survey',
      subjectId: '999',
    });

    const yetki = await sunucu
      .get('/api/audit?category=permission')
      .set('Cookie', oturum)
      .expect(200);
    const yetkiIds = yetki.body.items.map((x: { id: string }) => x.id);
    expect(yetkiIds).toContain(degisti);
    expect(yetkiIds).not.toContain(red);

    const hassas = await sunucu
      .get('/api/audit?category=sensitive')
      .set('Cookie', oturum)
      .expect(200);
    const hassasIds = hassas.body.items.map((x: { id: string }) => x.id);
    expect(hassasIds).toContain(red);
    expect(hassasIds).not.toContain(degisti);
  });

  it('portal.update kaydı Ayarlar süzgecinde görünür', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({
      actorId: adminId,
      action: 'portal.update',
      subjectType: 'portal',
    });
    const ayar = await sunucu
      .get('/api/audit?category=setting')
      .set('Cookie', oturum)
      .expect(200);
    expect(ayar.body.items.map((x: { id: string }) => x.id)).toContain(id);
  });
});
