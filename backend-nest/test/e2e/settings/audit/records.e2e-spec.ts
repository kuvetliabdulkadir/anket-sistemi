// İşlem günlüğü kayıtları: satır özeti, ayrıntı, sistem işleri ve dışa aktarma.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  adminId,
  giris,
  kayit,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('records');

describe('işlem günlüğü kayıtları', () => {
  it('satır kategorisini eylem kodundan türetir ve IP yalnız admine gider', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({
      actorId: adminId,
      action: 'phoneRevealed',
      subjectType: 'person',
      subjectId: '42',
      meta: { reason: 'destek talebi' },
      ip: '10.0.0.7',
    });

    const res = await sunucu
      .get('/api/audit')
      .set('Cookie', oturum)
      .expect(200);
    const satir = res.body.items.find((x: { id: string }) => x.id === id);
    expect(satir).toMatchObject({
      action: 'phoneRevealed',
      category: 'sensitive',
      target: 'person#42',
      result: 'ok',
      userName: 'E2E Günlük Admini',
      hasDiff: true,
      ip: '10.0.0.7',
    });
    expect(res.body).toMatchObject({ pageSize: 50, showIp: true });
    // Günlük silinemez: test kurumunda satırlar her çalıştırmada birikir (binlerce satıra ulaşabilir).
    // Bu yüzden sabit "false" beklenmez; bayrak toplamla tutarlı mı ona bakılır (sınır 5.000).
    expect(res.body.truncated).toBe(res.body.total >= 5000);
    expect(res.body.keptSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('ayrıntı meta ve değişen alanları verir', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({
      actorId: adminId,
      action: 'person.update',
      subjectType: 'person',
      subjectId: '7',
      meta: { fields: 'first_name,unit', locked: false },
    });

    const res = await sunucu
      .get(`/api/audit/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.meta).toMatchObject({
      fields: 'first_name,unit',
      locked: 'false',
    });
    expect(res.body.diff).toEqual([
      { field: 'first_name', before: '', after: '' },
      { field: 'unit', before: '', after: '' },
    ]);
  });

  it('sistem işleri kullanıcısız görünür', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({ actorId: null, action: 'person.import' });

    const res = await sunucu
      .get('/api/audit')
      .set('Cookie', oturum)
      .expect(200);
    const satir = res.body.items.find((x: { id: string }) => x.id === id);
    expect(satir).toMatchObject({ userName: 'Sistem', userId: '' });
  });

  it('dışa aktarma kayıtları döndürür ve kendisini günlüğe yazar', async () => {
    const oturum = await giris(ADMIN);
    await kayit({ actorId: adminId, action: 'auth.login' });

    const res = await sunucu
      .post('/api/audit/export?category=login')
      .set('Cookie', oturum)
      .expect(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.items.length).toBeGreaterThan(0);

    const kendi = await pool.query<{ meta: Record<string, unknown> }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'audit.export'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(kendi.rows[0]?.meta).toMatchObject({ category: 'login' });
    expect(Number(kendi.rows[0]!.meta.count)).toBeGreaterThan(0);
  });
});
