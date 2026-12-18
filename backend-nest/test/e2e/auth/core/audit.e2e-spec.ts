// Denetim kaydı: giriş/çıkış satırları, hash zinciri ve değiştirilemezlik.
import { describe, expect, it } from 'vitest';
import { ADMIN, giris, ortamiKur, pool, sunucu } from './ortam.js';

ortamiKur('audit');

describe('denetim kaydı', () => {
  it('giriş ve çıkış audit.log satırı yazar, zincir kopmaz', async () => {
    const once = await pool.query<{ n: string }>(
      'SELECT count(*) n FROM audit.log',
    );

    const c = await giris(ADMIN);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);

    const sonra = await pool.query<{ n: string }>(
      'SELECT count(*) n FROM audit.log',
    );
    expect(Number(sonra.rows[0]!.n)).toBeGreaterThan(Number(once.rows[0]!.n));

    // Hash zinciri KİRACI BAŞINA tutuluyor: her kiracının ilk satırında prev_hash boştur,
    // sonraki satırların prev_hash'i aynı kiracıdaki önceki satırın hash'i olmalı.
    //
    // 'e2e-audit' kiracısı dışarıda: işlem günlüğü OKUMA testleri satırları doğrudan
    // veritabanına yazıyor (uygulama üzerinden değil), yani o kiracının zinciri zaten
    // gerçek bir zincir değil. audit.log güncellenemediği ve 365 günden yeni satır
    // silinemediği için o veri geliştirme veritabanında kalıcıdır.
    const satirlar = await pool.query<{
      tenant: string;
      prev: string | null;
      h: string;
    }>(
      `SELECT a.tenant_id::text tenant, encode(a.prev_hash,'hex') prev, encode(a.hash,'hex') h
         FROM audit.log a
         JOIN sys.tenants t ON t.id = a.tenant_id
        WHERE t.slug <> 'e2e-audit'
        ORDER BY a.tenant_id, a.id`,
    );
    const sonHash = new Map<string, string>();
    let kontrolEdilen = 0;
    for (const satir of satirlar.rows) {
      const onceki = sonHash.get(satir.tenant);
      if (onceki === undefined) {
        expect(satir.prev).toBeNull();
      } else {
        expect(satir.prev).toBe(onceki);
        kontrolEdilen++;
      }
      sonHash.set(satir.tenant, satir.h);
    }
    // En az bir bağ gerçekten sınandı mı (testin boşa geçmediğinin güvencesi).
    expect(kontrolEdilen).toBeGreaterThan(0);
  });

  it('audit.log güncellenemez ve silinemez', async () => {
    await expect(
      pool.query(
        "UPDATE audit.log SET action='degistirildi' WHERE id=(SELECT min(id) FROM audit.log)",
      ),
    ).rejects.toThrow(/yalnız ekleme/);
    await expect(
      pool.query(
        'DELETE FROM audit.log WHERE id=(SELECT min(id) FROM audit.log)',
      ),
    ).rejects.toThrow(/yalnız ekleme/);
  });
});
