// Deneme kişileri tohumu (yalnız GELİŞTİRME ve deneme ortamı için).
//
// Neden gerekiyor: Kişiler ekranı boş veritabanında boş görünüyor; süzgeçleri, sayfalamayı
// ve "kilitli kayıt" davranışını görmek için elle 30 kişi girmek gerekiyordu.
//
// Kullanım:
//   npm run seed:people              → eksik olanları ekler
//   npm run seed:people -- --temizle → önce ELLE EKLENMEMİŞ deneme kişilerini siler, sonra ekler
//
// Telefonlar şifrelenerek yazılır (APP_ENCRYPTION_KEY gerekir); numaralar 0555 000 00 xx
// aralığından, yani gerçek kimsenin numarası değil. Kişiler kurumun MEVCUT birimlerine
// dağıtılır: önce `npm run seed:units` çalışmış olmalı.
//
// Canlı sunucuda çalıştırılmaz: NODE_ENV=production ise reddeder.
import { Pool } from 'pg';
import { encrypt, loadKey } from '../../common/security/crypto.js';
import { blindIndex, deriveKey } from '../../common/security/keys.js';
import { normPhone, phoneLast4 } from '../../common/text/phone.js';

/** Tohum kişilerin sicil kodları bu ön ekle başlar: temizlik bunları tanır. */
const ON_EK = 'DENEME-';

interface Tohum {
  type: 'employee' | 'customer' | 'stakeholder';
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  source: 'manual' | 'excel' | 'integration';
  passive?: boolean;
  smsOk?: boolean;
}

/**
 * Deneme verisi. Kasten çeşitli: Türkçe harfli adlar (arama katlamasını denemek için),
 * numarası olmayan kişi, SMS istemeyen kişi, pasif kayıt, entegrasyondan gelen kilitli
 * kayıtlar ve Excel'den gelmiş kayıtlar.
 */
const TOHUMLAR: Tohum[] = [
  { type: 'employee', firstName: 'Ayşe', lastName: 'Yılmaz', phone: '0555 000 00 01', email: 'ayse.yilmaz@ornek.local', source: 'manual' },
  { type: 'employee', firstName: 'Mehmet', lastName: 'Demir', phone: '0555 000 00 02', email: 'mehmet.demir@ornek.local', source: 'manual' },
  { type: 'employee', firstName: 'Zeynep', lastName: 'Kaya', phone: '0555 000 00 03', email: null, source: 'manual' },
  { type: 'employee', firstName: 'İbrahim', lastName: 'Şahin', phone: '0555 000 00 04', email: 'ibrahim.sahin@ornek.local', source: 'excel' },
  { type: 'employee', firstName: 'Elif', lastName: 'Çelik', phone: '0555 000 00 05', email: null, source: 'excel' },
  { type: 'employee', firstName: 'Mustafa', lastName: 'Öztürk', phone: '0555 000 00 06', email: null, source: 'excel' },
  { type: 'employee', firstName: 'Fatma', lastName: 'Güneş', phone: null, email: 'fatma.gunes@ornek.local', source: 'manual' },
  { type: 'employee', firstName: 'Ahmet', lastName: 'Arslan', phone: '0555 000 00 08', email: null, source: 'manual', smsOk: false },
  { type: 'employee', firstName: 'Hüseyin', lastName: 'Doğan', phone: '0555 000 00 09', email: null, source: 'integration' },
  { type: 'employee', firstName: 'Merve', lastName: 'Aydın', phone: '0555 000 00 10', email: null, source: 'integration' },
  { type: 'employee', firstName: 'Emre', lastName: 'Kılıç', phone: '0555 000 00 11', email: null, source: 'manual', passive: true },
  { type: 'employee', firstName: 'Seda', lastName: 'Aksoy', phone: '0555 000 00 12', email: null, source: 'excel' },
  { type: 'employee', firstName: 'Burak', lastName: 'Taş', phone: '0555 000 00 13', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Gül', lastName: 'Ünal', phone: '0555 000 00 14', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Okan', lastName: 'Bulut', phone: '0555 000 00 15', email: null, source: 'excel' },
  { type: 'employee', firstName: 'Deniz', lastName: 'Yavuz', phone: '0555 000 00 16', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Cem', lastName: 'Erdoğan', phone: '0555 000 00 17', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Pınar', lastName: 'Koç', phone: '0555 000 00 18', email: null, source: 'excel' },
  { type: 'employee', firstName: 'Serkan', lastName: 'Polat', phone: '0555 000 00 19', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Nalan', lastName: 'Özdemir', phone: '0555 000 00 20', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Tolga', lastName: 'Keskin', phone: '0555 000 00 21', email: null, source: 'excel' },
  { type: 'employee', firstName: 'Buse', lastName: 'Yıldız', phone: '0555 000 00 22', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Kaan', lastName: 'Acar', phone: '0555 000 00 23', email: null, source: 'manual', passive: true },
  { type: 'employee', firstName: 'Melis', lastName: 'Turan', phone: '0555 000 00 24', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Onur', lastName: 'Başak', phone: '0555 000 00 25', email: null, source: 'integration' },
  { type: 'employee', firstName: 'Simge', lastName: 'Duman', phone: '0555 000 00 26', email: null, source: 'manual' },
  { type: 'employee', firstName: 'Barış', lastName: 'Sezer', phone: '0555 000 00 27', email: null, source: 'excel' },
  { type: 'employee', firstName: 'Ece', lastName: 'Korkmaz', phone: '0555 000 00 28', email: null, source: 'manual' },
  { type: 'customer', firstName: 'Hakan', lastName: 'Bayrak', phone: '0555 000 00 29', email: 'hakan@musteri.local', source: 'manual' },
  { type: 'customer', firstName: 'Yasemin', lastName: 'Ergün', phone: '0555 000 00 30', email: null, source: 'manual' },
  { type: 'customer', firstName: 'Volkan', lastName: 'Sarı', phone: '0555 000 00 31', email: null, source: 'integration' },
  { type: 'stakeholder', firstName: 'Murat', lastName: 'Çakır', phone: '0555 000 00 32', email: 'murat@paydas.local', source: 'manual' },
  { type: 'stakeholder', firstName: 'Leyla', lastName: 'Şen', phone: '0555 000 00 33', email: null, source: 'manual' },
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Deneme kişileri canlı sunucuya eklenmez (NODE_ENV=production).');
  }
  const temizle = process.argv.slice(2).includes('--temizle');

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  // Telefon alt anahtarları: people-crypto.service.ts ile AYNI türetme, yoksa yazdığımız
  // numaralar uygulamanın okuyamadığı veri olur.
  const ana = loadKey(process.env.APP_ENCRYPTION_KEY);
  const encKey = deriveKey(ana, 'phone-enc');
  const bidxKey = deriveKey(ana, 'phone-bidx');

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const kiraci = await client.query<{ id: string; name: string }>(
      'SELECT id, name FROM sys.tenants ORDER BY id LIMIT 1',
    );
    const tenant = kiraci.rows[0];
    if (!tenant) throw new Error('Kiracı yok. Önce: npm run seed:admin -- <e-posta>');

    // Kişiler kurumun aktif birimlerine sırayla dağıtılır; yaprak birimler önce gelsin
    // diye derinliğe göre tersten sıralanıyor (kişi genelde en alt birimde durur).
    const birimler = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM org.units
        WHERE tenant_id = $1 AND status = 'active'
        ORDER BY depth DESC, id`,
      [tenant.id],
    );
    if (birimler.rowCount === 0) {
      throw new Error('Aktif birim yok. Önce: npm run seed:units');
    }

    if (temizle) {
      const silinecek = `(SELECT id FROM people.persons
                           WHERE tenant_id = ${Number(tenant.id)} AND external_ref LIKE '${ON_EK}%')`;
      await client.query(`DELETE FROM people.group_members WHERE person_id IN ${silinecek}`);
      await client.query(`DELETE FROM people.person_history WHERE person_id IN ${silinecek}`);
      await client.query(`DELETE FROM people.unit_assignments WHERE person_id IN ${silinecek}`);
      const r = await client.query(
        `DELETE FROM people.persons WHERE tenant_id = $1 AND external_ref LIKE $2`,
        [tenant.id, `${ON_EK}%`],
      );
      console.log(`Önceki deneme kişileri silindi: ${r.rowCount}`);
    }

    let eklenen = 0;
    let atlanan = 0;

    for (const [sira, t] of TOHUMLAR.entries()) {
      const sicil = `${ON_EK}${String(sira + 1).padStart(3, '0')}`;
      const birim = birimler.rows[sira % birimler.rowCount!]!;

      // Sicil kodu tekil: kayıt varsa dokunulmaz (komut tekrar çalıştırılabilir).
      const var_mi = await client.query(
        'SELECT 1 FROM people.persons WHERE tenant_id = $1 AND external_ref = $2',
        [tenant.id, sicil],
      );
      if (var_mi.rowCount) {
        atlanan += 1;
        continue;
      }

      const tel = t.phone ? normPhone(t.phone) : null;
      if (t.phone && !tel) throw new Error(`Tohumdaki numara geçersiz: ${t.phone}`);

      const kisi = await client.query<{ id: string }>(
        `INSERT INTO people.persons
           (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4,
            email_enc, external_ref, sms_ok, wa_ok, source, status, deactivated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,$11,$12,$13)
         RETURNING id`,
        [
          tenant.id,
          t.firstName,
          t.lastName,
          birim.id,
          tel ? encrypt(tel, encKey) : null,
          tel ? blindIndex(tel, bidxKey) : null,
          tel ? phoneLast4(tel) : null,
          t.email ? encrypt(t.email, encKey) : null,
          sicil,
          t.smsOk ?? true,
          t.source,
          t.passive ? 'passive' : 'active',
          t.passive ? new Date() : null,
        ],
      );

      // Kişinin türü artık rolünden gelir (people.persons.type kolonu yok).
      await client.query(
        `INSERT INTO people.person_roles (person_id, role_id)
         SELECT $1::bigint, id FROM people.roles WHERE tenant_id = $2 AND code = $3`,
        [kisi.rows[0]!.id, tenant.id, t.type],
      );

      // Birim geçmişi: katılım raporları "o anda hangi birimdeydi" sorusunu buradan sorar.
      // Pasif kişinin açık ataması olmaz (pasife alma ucu da kapatıyor).
      await client.query(
        `INSERT INTO people.unit_assignments (person_id, unit_id, valid_from, valid_to)
         VALUES ($1,$2,now(),$3)`,
        [kisi.rows[0]!.id, birim.id, t.passive ? new Date() : null],
      );
      eklenen += 1;
    }

    await client.query('COMMIT');

    console.log('');
    console.log(`Kiracı: ${tenant.name}`);
    console.log(`Eklenen: ${eklenen}, zaten vardı: ${atlanan}`);
    console.log(`Birimlere dağıtıldı: ${birimler.rowCount} aktif birim`);
    console.log('');
    console.log('  Numaralar 0555 000 00 xx aralığında (gerçek kimseye ait değil) ve şifreli saklanıyor.');
    console.log('  Panelde Kişiler ekranını açıp süzgeçleri deneyebilirsin.');
    console.log('  Silmek için: npm run seed:people -- --temizle');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
