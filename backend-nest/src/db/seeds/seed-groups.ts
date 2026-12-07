// Deneme grupları tohumu (yalnız GELİŞTİRME ve deneme ortamı için).
//
// Neden gerekiyor: Gruplar ekranı boş veritabanında boş görünüyor. Statik ve dinamik
// grubun farkını, kapsam dışı üye sayacını ve pasif grup satırını görmek için elle
// grup açmak gerekiyordu.
//
// Kullanım:
//   npm run seed:groups              → eksik olanları ekler
//   npm run build; node --env-file=.env dist/db/seeds/seed-groups.js --temizle
//                                    → önce deneme gruplarını siler, sonra ekler
//
// NOT: `npm run seed:groups -- --temizle` BU MAKİNEDE ÇALIŞMAZ. npm, `--temizle`yi
// kendi ayarı sanıp yutuyor ("Unknown cli config") ve bayrak script'e ulaşmıyor;
// temizlik sessizce atlanır. Bu yüzden doğrudan node ile çağrılır.
//
// Önce `npm run seed:units` ve `npm run seed:people` çalışmış olmalı: dinamik gruplardan
// biri kurumun kök birimine, statik gruplar da mevcut kişilere bağlanıyor.
//
// Canlı sunucuda çalıştırılmaz: NODE_ENV=production ise reddeder.
import { Pool } from 'pg';

/** Tohum grupların adı bu ön ekle başlar: temizlik bunları tanır. */
const ON_EK = 'Deneme ';

/** Kural koşulu; people.groups.rule kolonunda {"all": [...]} olarak saklanır. */
interface Kural {
  field: 'unit' | 'type' | 'source';
  op: 'under' | 'eq' | 'neq';
  value: string;
}

interface Tohum {
  /** ON_EK olmadan yazılır; ad kurulurken başına eklenir. */
  ad: string;
  aciklama: string;
  /** Dinamik grupta kural üretici (birim kimliği çalışma anında belli olur). */
  kural?: (kokBirimId: string) => Kural[];
  /** Statik grupta üye seçici: kişi listesinden hangilerinin alınacağı. */
  uyeler?: (kisiler: Kisi[]) => Kisi[];
  pasif?: boolean;
}

interface Kisi {
  id: string;
  type: 'employee' | 'customer' | 'stakeholder';
  source: 'manual' | 'excel' | 'integration';
}

const TOHUMLAR: Tohum[] = [
  {
    ad: 'Tüm Çalışanlar',
    aciklama: 'Kişi türü "Çalışan" olan herkes; liste her kullanımda yeniden hesaplanır.',
    kural: () => [{ field: 'type', op: 'eq', value: 'employee' }],
  },
  {
    ad: 'Merkez ve Alt Birimler',
    aciklama: 'Kök birim ve altındaki bütün birimlerdeki kişiler.',
    kural: (kok) => [{ field: 'unit', op: 'under', value: kok }],
  },
  {
    ad: 'Excel ile Gelen Çalışanlar',
    aciklama: 'İki koşul VE ile bağlı: kaynağı Excel olan çalışanlar.',
    kural: () => [
      { field: 'type', op: 'eq', value: 'employee' },
      { field: 'source', op: 'eq', value: 'excel' },
    ],
  },
  {
    ad: 'Müşteri Memnuniyeti Listesi',
    aciklama: 'Elle seçilmiş müşteriler (statik grup).',
    uyeler: (k) => k.filter((x) => x.type === 'customer').slice(0, 10),
  },
  {
    ad: 'Pilot Ekip',
    aciklama: 'Yeni anketleri önce deneyen küçük statik grup.',
    uyeler: (k) => k.filter((x) => x.type === 'employee').slice(0, 5),
  },
  {
    ad: 'Kapanmış Grup',
    aciklama: 'Pasif grup örneği: listede görünür ama gönderim kitlesinde seçilemez.',
    uyeler: (k) => k.filter((x) => x.type === 'employee').slice(5, 8),
    pasif: true,
  },
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Deneme grupları canlı sunucuya eklenmez (NODE_ENV=production).');
  }
  const temizle = process.argv.slice(2).includes('--temizle');

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const kiraci = await client.query<{ id: string; name: string }>(
      'SELECT id, name FROM sys.tenants ORDER BY id LIMIT 1',
    );
    const tenant = kiraci.rows[0];
    if (!tenant) throw new Error('Kiracı yok. Önce: npm run seed:admin -- <e-posta>');

    // Grubu "açan" kullanıcı: kiracının en eski kullanıcısı (kurulumdaki yönetici).
    const kullanici = await client.query<{ id: string }>(
      `SELECT id FROM iam.users WHERE tenant_id = $1 ORDER BY id LIMIT 1`,
      [tenant.id],
    );
    const sahip = kullanici.rows[0];
    if (!sahip) throw new Error('Kullanıcı yok. Önce: npm run seed:admin -- <e-posta>');

    // Dinamik kuralda kullanılacak kök birim (en üstteki aktif birim).
    const kok = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM org.units
        WHERE tenant_id = $1 AND status = 'active'
        ORDER BY depth, id LIMIT 1`,
      [tenant.id],
    );
    const kokBirim = kok.rows[0];
    if (!kokBirim) throw new Error('Aktif birim yok. Önce: npm run seed:units');

    // Statik grupların üyeleri mevcut AKTİF kişilerden seçilir.
    const kisiler = await client.query<Kisi>(
      `SELECT id::text AS id, people.primary_role(id) AS type, source::text AS source
         FROM people.persons
        WHERE tenant_id = $1 AND status = 'active'
        ORDER BY id`,
      [tenant.id],
    );
    if (kisiler.rowCount === 0) {
      throw new Error('Aktif kişi yok. Önce: npm run seed:people');
    }

    if (temizle) {
      // Üyelikler ON DELETE CASCADE ile düşer; yine de açıkça silinir ki
      // satır sayısı raporlanabilsin ve kural şemadan bağımsız kalsın.
      await client.query(
        `DELETE FROM people.group_members
          WHERE group_id IN (SELECT id FROM people.groups
                              WHERE tenant_id = $1 AND name LIKE $2)`,
        [tenant.id, `${ON_EK}%`],
      );
      const r = await client.query(
        `DELETE FROM people.groups WHERE tenant_id = $1 AND name LIKE $2`,
        [tenant.id, `${ON_EK}%`],
      );
      console.log(`Önceki deneme grupları silindi: ${r.rowCount}`);
    }

    let eklenen = 0;
    let atlanan = 0;
    let uyelik = 0;

    for (const t of TOHUMLAR) {
      const ad = `${ON_EK}${t.ad}`;

      // Ad tekil (UNIQUE (tenant_id, name)): kayıt varsa dokunulmaz,
      // böylece komut tekrar tekrar çalıştırılabilir.
      const var_mi = await client.query(
        `SELECT 1 FROM people.groups WHERE tenant_id = $1 AND name = $2`,
        [tenant.id, ad],
      );
      if (var_mi.rowCount! > 0) {
        atlanan += 1;
        continue;
      }

      const dinamik = Boolean(t.kural);
      const kural = t.kural ? JSON.stringify({ all: t.kural(kokBirim.id) }) : null;

      const grup = await client.query<{ id: string }>(
        `INSERT INTO people.groups
           (tenant_id, name, description, is_dynamic, rule, created_by, status, deactivated_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)
         RETURNING id`,
        [
          tenant.id,
          ad,
          t.aciklama,
          dinamik,
          kural,
          sahip.id,
          t.pasif ? 'passive' : 'active',
          t.pasif ? new Date() : null,
        ],
      );
      const grupId = grup.rows[0]!.id;

      // Statik grupta üyeler yazılır; dinamik grupta üye listesi TUTULMAZ.
      const secilen = t.uyeler ? t.uyeler(kisiler.rows) : [];
      for (const k of secilen) {
        const r = await client.query(
          `INSERT INTO people.group_members (group_id, person_id) VALUES ($1,$2)
           ON CONFLICT (group_id, person_id) DO NOTHING`,
          [grupId, k.id],
        );
        // Atlanan satır sayılmasın: rowCount gerçekten yazılanı söyler.
        uyelik += r.rowCount ?? 0;
      }

      eklenen += 1;
    }

    await client.query('COMMIT');

    console.log('');
    console.log(`Kiracı: ${tenant.name}`);
    console.log(`Eklenen grup: ${eklenen}, zaten vardı: ${atlanan}`);
    console.log(`Yazılan statik üyelik: ${uyelik}`);
    console.log(`Dinamik kuraldaki kök birim: ${kokBirim.name}`);
    console.log('');
    console.log('  Panelde Kişiler > Gruplar sekmesini açıp statik/dinamik farkını görebilirsin.');
    console.log('  Silip yeniden yazmak için (npm bayrağı yutuyor, doğrudan node):');
    console.log('  npm run build; node --env-file=.env dist/db/seeds/seed-groups.js --temizle');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
