// Saklama süresi dolan kayıtlar: yaklaşan silmeler listesi ve gece temizliği.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  giris,
  kokId,
  ortamiKur,
  pool,
  saklama,
  sunucu,
  temizlik,
  tenantId,
  anahtar,
} from '../ortam.js';

ortamiKur('retention-purge');

describe('saklama süresi dolan kayıtlar', () => {
  it('yaklaşan silmeler: süresi dolmak üzere olan pasif kişi listelenir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .put('/api/settings/retention')
      .set('Cookie', oturum)
      .send(saklama({ people: 365 }))
      .expect(200);

    // 1 yıl = 365 gün; uyarı penceresi son 30 gün. 350 gün önce pasife alınan girer.
    await pool.query(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, status, deactivated_at)
       VALUES ($1,'Eski','Kayıt',$2,'passive', now() - interval '350 days'),
              ($1,'Yeni','Kayıt',$2,'passive', now() - interval '10 days')`,
      [tenantId, kokId],
    );

    const res = await sunucu
      .get('/api/settings/retention/upcoming')
      .set('Cookie', oturum)
      .expect(200);
    const kisi = res.body.find((x: { kind: string }) => x.kind === 'people');
    // Yalnız 350 gün önce pasife alınan sayılır.
    expect(kisi).toMatchObject({ count: 1, label: '1 pasif kişi' });
    expect(kisi.purgeAt).toMatch(/^\d{4}-/);
  });

  it('gece temizliği: süresi dolan pasif kişi ve kullanıcı kimliksizleşir; günde bir kez, 03:00 sonrası', async () => {
    temizlik.sifirla();
    const kisiler = (
      await pool.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, status, deactivated_at, external_ref, email_bidx)
         VALUES ($1,'Eski','Kayıt',$2,'passive', now() - interval '400 days', 'DIS-1', decode('01', 'hex')),
                ($1,'Yeni','Kayıt',$2,'passive', now() - interval '100 days', 'DIS-2', NULL),
                ($1,'Aktif','Kayıt',$2,'active', NULL, 'DIS-3', NULL)
         RETURNING id`,
        [tenantId, kokId],
      )
    ).rows.map((r) => r.id as string);
    const kullanici = (
      await pool.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, status, deactivated_at)
         VALUES ($1,'Eski Yönetici','e2e-settings-eski-${anahtar}@ozbag.local','x','passive', now() - interval '400 days')
         RETURNING id`,
        [tenantId],
      )
    ).rows[0].id as string;

    const bugun = new Date();
    const saat = (h: number) => {
      // İstanbul UTC+3: yerel saat h → UTC h-3
      const d = new Date(bugun);
      d.setUTCHours(h - 3, 0, 0, 0);
      return d;
    };
    expect(await temizlik.tur(saat(2), tenantId)).toBe(0); // 03:00 öncesi
    expect(await temizlik.tur(saat(4), tenantId)).toBe(2);
    expect(await temizlik.tur(saat(5), tenantId)).toBe(0); // aynı gün tekrar yok

    const p = await pool.query(
      `SELECT first_name, last_name, external_ref, purged_at IS NOT NULL AS silindi
         FROM people.persons WHERE id = ANY($1::bigint[]) ORDER BY id`,
      [kisiler],
    );
    // 053: kimliksizleşen kişide e-posta indeksi ve izni de temizlenir
    const iz = await pool.query(
      `SELECT email_bidx IS NULL AS indeks_yok, email_ok FROM people.persons WHERE id = $1`,
      [kisiler[0]],
    );
    expect(iz.rows[0]).toEqual({ indeks_yok: true, email_ok: false });
    expect(p.rows).toEqual([
      {
        first_name: 'Silinmiş',
        last_name: `kişi #${kisiler[0]}`,
        external_ref: null,
        silindi: true,
      },
      {
        first_name: 'Yeni',
        last_name: 'Kayıt',
        external_ref: 'DIS-2',
        silindi: false,
      },
      {
        first_name: 'Aktif',
        last_name: 'Kayıt',
        external_ref: 'DIS-3',
        silindi: false,
      },
    ]);
    const u = await pool.query(
      `SELECT name, email FROM iam.users WHERE id=$1`,
      [kullanici],
    );
    expect(u.rows[0]).toEqual({
      name: `Silinmiş kullanıcı #${kullanici}`,
      email: null,
    });

    const log = await pool.query(
      `SELECT actor_id, meta FROM audit.log WHERE tenant_id=$1 AND action='retention.purge' ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(log.rows[0]).toEqual({
      actor_id: null,
      meta: { people: 1, users: 1 },
    });
  });
});
