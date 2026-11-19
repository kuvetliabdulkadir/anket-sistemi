// Her rol için bir deneme hesabı kuran tohum komutu.
//
// Neden gerekiyor: ekranların çoğu role ve kapsama göre farklı davranıyor (Birimler
// ekranı "Birimleri yönet" izni yoksa salt okunur açılıyor, kapsam dışı birim hiç
// görünmüyor). Bunu elle denemek için her seferinde kullanıcı açıp rol atamak gerekiyordu.
//
// Kullanım:
//   npm run seed:demo-users                 (varsayılan parola)
//   npm run seed:demo-users -- "Parola1234" (parolayı sen seç)
//
// Komut tekrar çalıştırılabilir: var olan kullanıcı yeniden oluşturulmaz, parolası ve
// rol ataması güncellenir. Hesaplar YALNIZ yerel geliştirme içindir.
import { Pool, type PoolClient } from 'pg';
import { PERMISSION_CATALOG } from '../../common/security/permissions.js';
import { hashPassword } from '../../modules/auth/lib/password.js';
import { cmdKacisiniCoz } from './cli-arg.js';

/** Parola verilmezse bu kullanılır (yerel deneme; gerçek kurulumda asla). */
const VARSAYILAN_PAROLA = 'DenemeParola2026';

/** E-posta sonekleri tek yerden: hepsi .local, gerçek bir adrese posta gitmesin. */
const ALAN = 'ozbag.local';

/**
 * Kurulacak roller. Kapsam iki türlü oluyor:
 *   'kok'  → kurumun kök birimi ve altı (yönetici her şeyi görür)
 *   'dal'  → kökün altındaki ilk birim ve altı (kapsam sınırı denemek için)
 *   null   → hiç rol atanmaz (yetkisiz kullanıcı)
 */
const ROLLER = [
  {
    hesap: 'demo-birim',
    ad: 'Demo Birim Yöneticisi',
    rol: 'Demo Birim Yöneticisi',
    izinler: ['units.manage', 'units.import', 'report.view'],
    kapsam: 'kok' as const,
    not: 'Birimler ekranını düzenleyebilir (canManage true) ve Excel ile birim aktarır',
  },
  {
    hesap: 'demo-anket',
    ad: 'Demo Anket Yöneticisi',
    rol: 'Demo Anket Yöneticisi',
    izinler: [
      'survey.create',
      'template.save',
      'dispatch.send',
      'report.view',
      'people.manage',
      'groups.manage',
    ],
    // Kapsam bilerek dar: böylece hem salt okunur görünüm hem kapsam sınırı tek ekranda denenir.
    kapsam: 'dal' as const,
    not: 'Birim ağacını yalnız okur ve yalnız kendi dalını görür',
  },
  {
    hesap: 'demo-rapor',
    ad: 'Demo Raporcu',
    rol: 'Demo Raporcu',
    izinler: ['report.view', 'report.export'],
    kapsam: 'dal' as const,
    not: 'Yalnız kendi dalını görür; birim düzenleyemez',
  },
  {
    hesap: 'demo-rehber',
    ad: 'Demo Rehber Sorumlusu',
    rol: 'Demo Rehber Sorumlusu',
    // Grup YAZMA izni bilerek yok: Gruplar sekmesi görünür ama salt okunur açılır
    // (canEdit false), "Grup oluştur" ve toplu "Gruba ekle" çizilmez.
    izinler: ['people.manage', 'people.import'],
    kapsam: 'kok' as const,
    not: 'Kişileri yönetir ve Excel ile aktarır; grup YAZAMAZ, birim düzenleyemez',
  },
  {
    hesap: 'demo-grup',
    ad: 'Demo Grup Sorumlusu',
    rol: 'Demo Grup Sorumlusu',
    // Yalnız grup yetkisi: /kisiler bu kullanıcıyı Gruplar sekmesine yönlendirir,
    // kişi listesi ve içe aktarma sekmesi hiç görünmez.
    izinler: ['groups.manage'],
    kapsam: 'kok' as const,
    not: 'Yalnız grupları yönetir; Kişiler menüsü Gruplar sekmesine götürür',
  },
  {
    hesap: 'demo-yetkisiz',
    ad: 'Demo Yetkisiz Kullanıcı',
    rol: null,
    izinler: [],
    kapsam: null,
    not: 'Hiç izni yok: "Bekleyen Anketlerim" ekranına düşer',
  },
];

/** Süper yönetici ayrı duruyor: rolle değil, is_super_admin bayrağıyla yetkili. */
const SUPER = {
  hesap: 'demo-super',
  ad: 'Demo Süper Yönetici',
  not: 'Her izin, kapsam sınırı yok',
};

async function main(): Promise<void> {
  const parola = process.argv[2]
    ? cmdKacisiniCoz(process.argv[2])
    : VARSAYILAN_PAROLA;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString)
    throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  const ozet = await hashPassword(parola);
  const pool = new Pool({ connectionString });
  const c = await pool.connect();

  try {
    await c.query('BEGIN');

    // Tek kiracılı kurulum: ilk kiracı kullanılır.
    const kiraci = await c.query<{ id: string }>(
      'SELECT id FROM sys.tenants ORDER BY id LIMIT 1',
    );
    const tenantId = kiraci.rows[0]?.id;
    if (!tenantId)
      throw new Error('Kiracı yok. Önce: npm run seed:admin -- <e-posta>');

    // Kapsam için birimler. Kök yoksa komut durur: rol ataması birime bağlı.
    const kok = await c.query<{ id: string; path: string }>(
      `SELECT id, path::text FROM org.units
        WHERE tenant_id = $1 AND parent_id IS NULL ORDER BY id LIMIT 1`,
      [tenantId],
    );
    if (!kok.rows[0])
      throw new Error('Kök birim yok. Önce: npm run seed:units');

    const dal = await c.query<{ id: string; path: string }>(
      `SELECT id, path::text FROM org.units
        WHERE tenant_id = $1 AND parent_id = $2 AND status = 'active' ORDER BY id LIMIT 1`,
      [tenantId, kok.rows[0].id],
    );
    // Alt birim yoksa dar kapsamlı hesap da kökü görür; deneme yine çalışır.
    const dalBirim = dal.rows[0] ?? kok.rows[0];

    // İzin kataloğu: roller ancak var olan izne bağlanabilir.
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module,
                                          is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const superId = await kullaniciKur(
      c,
      tenantId,
      SUPER.hesap,
      SUPER.ad,
      ozet,
      true,
    );
    const satirlar = [
      {
        eposta: eposta(SUPER.hesap),
        ad: SUPER.ad,
        rol: '— (süper yönetici)',
        kapsam: 'tüm kurum',
        not: SUPER.not,
      },
    ];

    for (const r of ROLLER) {
      const userId = await kullaniciKur(
        c,
        tenantId,
        r.hesap,
        r.ad,
        ozet,
        false,
      );

      // Önceki atama silinir: komut tekrar çalıştığında izinler birikmesin.
      await c.query('DELETE FROM iam.role_assignments WHERE user_id = $1', [
        userId,
      ]);

      let kapsamMetni = 'yok';
      if (r.rol) {
        const rolId = await rolKur(c, tenantId, r.rol, r.izinler);
        const birim = r.kapsam === 'dal' ? dalBirim : kok.rows[0]!;
        await c.query(
          `INSERT INTO iam.role_assignments
             (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
           VALUES ($1,$2,$3,$4::ltree,true,$5)`,
          [userId, rolId, birim.id, birim.path, superId],
        );
        kapsamMetni = `${birim.path} ve altı`;
      }

      satirlar.push({
        eposta: eposta(r.hesap),
        ad: r.ad,
        rol: r.rol ?? '— (rolsüz)',
        kapsam: kapsamMetni,
        not: r.not,
      });
    }

    await c.query('COMMIT');

    console.log('');
    console.log('Deneme hesapları hazır. Hepsinin parolası aynı:');
    console.log(`  ${parola}`);
    console.log('');
    console.table(satirlar);
    console.log('Not: bu hesaplar yalnız yerel geliştirme içindir.');
    console.log(
      'Parolayı değiştirmek için: npm run seed:demo-users -- "YeniParola123"',
    );
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
    await pool.end();
  }
}

/** demo-birim → demo-birim@ozbag.local */
function eposta(hesap: string): string {
  return `${hesap}@${ALAN}`;
}

/** Kullanıcıyı ekler ya da parolasını/adını günceller; id'sini verir. */
async function kullaniciKur(
  c: PoolClient,
  tenantId: string,
  hesap: string,
  ad: string,
  ozet: string,
  superAdmin: boolean,
): Promise<string> {
  const email = eposta(hesap);

  const varolan = await c.query<{ id: string }>(
    'SELECT id FROM iam.users WHERE tenant_id = $1 AND lower(email) = lower($2)',
    [tenantId, email],
  );

  if (varolan.rows[0]) {
    // Kurulu 2FA silinir: deneme hesabına kod olmadan girilsin.
    await c.query(
      'DELETE FROM iam.totp_recovery_codes WHERE user_id = $1',
      [varolan.rows[0].id],
    );
    await c.query('DELETE FROM iam.user_totp WHERE user_id = $1', [
      varolan.rows[0].id,
    ]);
    // Kilit ve "parolanı değiştir" bayrağı da temizlenir: hesap hep girilebilir olsun.
    await c.query(
      `UPDATE iam.users
          SET name = $2, password = $3, is_super_admin = $4, status = 'active',
              deactivated_at = NULL, failed_login_count = 0, locked_until = NULL,
              must_change_password = false
        WHERE id = $1`,
      [varolan.rows[0].id, ad, ozet, superAdmin],
    );
    return varolan.rows[0].id;
  }

  const eklenen = await c.query<{ id: string }>(
    `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
     VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [tenantId, ad, email, ozet, superAdmin],
  );
  return eklenen.rows[0]!.id;
}

/** Rolü ekler ya da izin listesini verilen hale getirir; id'sini verir. */
async function rolKur(
  c: PoolClient,
  tenantId: string,
  ad: string,
  izinler: string[],
): Promise<string> {
  const rol = await c.query<{ id: string }>(
    `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,$2)
     ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [tenantId, ad],
  );
  const rolId = rol.rows[0]!.id;

  // İzinler her çalıştırmada baştan yazılır: katalogdan izin çıkarıldıysa rolde kalmasın.
  await c.query('DELETE FROM iam.role_permissions WHERE role_id = $1', [rolId]);
  await c.query(
    `INSERT INTO iam.role_permissions (role_id, permission_id)
     SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
    [rolId, izinler],
  );

  return rolId;
}

await main();
