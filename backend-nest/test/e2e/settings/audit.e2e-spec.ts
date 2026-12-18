// İşlem günlüğü uçlarının uçtan uca testleri. Sözleşme: frontend/packages/api/src/audit.ts
//
// Çalıştırma: npm run test:e2e
//
// Kendi kiracısını ('e2e-audit') kurar. audit.log SİLİNEMEZ (yalnız ekleme kabul eden
// tablo), bu yüzden testler kendi yazdıkları kayıtları kimliklerinden bulur; "listede
// şu kadar satır var" gibi kesin sayı beklentisi kurulamaz.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz } from '../../helpers/e2e.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';

const ADMIN = 'e2e-audit-admin@ozbag.local';
const YONETICI = 'e2e-audit-user@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;

let tenantId: string;
let adminId: string;
let yoneticiId: string;

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/**
 * Günlüğe doğrudan kayıt yazar. prev_hash ELLE bağlanır: auth e2e testi zincirin
 * kopmadığını BÜTÜN kiracılarda doğruluyor, bu yüzden ham satır da önceki satırın
 * hash'ine bağlanmak zorunda. Hash değerinin kendisi rastgele; bu test zincirin
 * bağını sınıyor, hash hesabını değil (onu npm run audit:verify yapıyor).
 */
async function kayit(veri: {
  actorId: string | null;
  action: string;
  subjectType?: string | null;
  subjectId?: string | null;
  meta?: Record<string, unknown> | null;
  ip?: string | null;
  gunOnce?: number;
}): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO audit.log (tenant_id, actor_id, action, subject_type, subject_id, meta, ip,
                            prev_hash, hash, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,
             (SELECT hash FROM audit.log WHERE tenant_id = $1 ORDER BY id DESC LIMIT 1),
             sha256(random()::text::bytea), now() - ($8 || ' days')::interval)
     RETURNING id::text AS id`,
    [
      tenantId,
      veri.actorId,
      veri.action,
      veri.subjectType ?? null,
      veri.subjectId ?? null,
      veri.meta ? JSON.stringify(veri.meta) : null,
      veri.ip ?? null,
      veri.gunOnce ?? 0,
    ],
  );
  return r.rows[0]!.id;
}

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  const modul = e2e.modul;
  app = e2e.app;
  sunucu = e2e.sunucu;
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(() => {
  hizSiniri.sifirla();
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Günlük','e2e-audit')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    adminId = await kullaniciKur(ADMIN, 'E2E Günlük Admini', true);
    yoneticiId = await kullaniciKur(YONETICI, 'E2E Günlük Yöneticisi', false);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('işlem günlüğü', () => {
  it('oturumsuz 401', async () => {
    const res = await sunucu.get('/api/audit').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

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
    // Günlük silinemez: test kurumunda satırlar her çalıştırmada birikir (19 Kasım'da 5.000'i aştı).
    // Bu yüzden sabit "false" beklenmez; bayrak toplamla tutarlı mı ona bakılır (sınır 5.000).
    expect(res.body.truncated).toBe(res.body.total >= 5000);
    expect(res.body.keptSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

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

  /**
   * Arama büyük/küçük harf farkını eşitlemek zorunda. Kusur buydu: metin JS'te Türkçe
   * kuralla küçültülüyor ("IMPORT" → "ımport"), karşılaştırma ise veritabanının lower()'ı
   * ile yapılıyordu; büyük harfle arayan hiçbir satır bulamıyordu.
   */
  it('arama büyük harfle de bulur (eylem kodu ve kullanıcı adı)', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({ actorId: adminId, action: 'person.import' });

    const ara = async (q: string) => {
      const res = await sunucu
        .get(`/api/audit?q=${encodeURIComponent(q)}`)
        .set('Cookie', oturum)
        .expect(200);
      return res.body.items.map((x: { id: string }) => x.id) as string[];
    };

    // "I" harfi: Türkçe küçültmede "ı" olurdu, veritabanında "i" yazıyor.
    expect(await ara('IMPORT')).toContain(id);
    expect(await ara('import')).toContain(id);
    // Kullanıcı adı da aranıyor; adda Türkçe harf var ("E2E Günlük Admini").
    expect(await ara('GÜNLÜK ADMINI')).toContain(id);
    expect(await ara('bulunmayan-bir-sey')).not.toContain(id);
  });

  it('aramadaki joker karakterler kaçırılır', async () => {
    const oturum = await giris(ADMIN);
    const id = await kayit({ actorId: adminId, action: 'person.update' });

    // "_" tek karakter jokeri olarak geçerse her satırı getirirdi; gerçek "_" aranıyor.
    const res = await sunucu
      .get('/api/audit?q=_')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body.items.map((x: { id: string }) => x.id)).not.toContain(id);

    // Gerçekten "_" içeren eylem kodu bulunuyor.
    const altCizgili = await kayit({
      actorId: adminId,
      action: 'auth.password_reset',
    });
    const res2 = await sunucu
      .get('/api/audit?q=_')
      .set('Cookie', oturum)
      .expect(200);
    expect(res2.body.items.map((x: { id: string }) => x.id)).toContain(
      altCizgili,
    );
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

  it('sayfalama: ikinci sayfa birincinin satırlarını tekrar etmez', async () => {
    const oturum = await giris(ADMIN);
    // Sayfa boyu 50; iki sayfa dolsun diye en az 51 satır gerekiyor.
    for (let i = 0; i < 51; i++) {
      await kayit({
        actorId: adminId,
        action: 'person.update',
        subjectId: `sayfa-${i}`,
      });
    }

    const birinci = await sunucu
      .get('/api/audit?page=1')
      .set('Cookie', oturum)
      .expect(200);
    const ikinci = await sunucu
      .get('/api/audit?page=2')
      .set('Cookie', oturum)
      .expect(200);

    expect(birinci.body.items).toHaveLength(50);
    expect(ikinci.body.items.length).toBeGreaterThan(0);
    expect(birinci.body.pageSize).toBe(50);
    const ilkKimlikler = new Set(
      birinci.body.items.map((x: { id: string }) => x.id),
    );
    for (const satir of ikinci.body.items as { id: string }[]) {
      expect(ilkKimlikler.has(satir.id)).toBe(false);
    }

    await sunucu.get('/api/audit?page=0').set('Cookie', oturum).expect(400);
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
