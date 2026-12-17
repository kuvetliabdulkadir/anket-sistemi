// Kuvetli Ticaret örnek birim ağacı: tek komutla kurar, ağacı GERÇEK dış API'den gönderir.
//
// Yaptıkları:
//   1) Kök birimin adını "Kuvetli Ticaret" yapar (geçmişe not düşer).
//   2) Dosyadaki eksik birim türlerini açar (Mağaza, Alım-Satış Noktası, Tüccar "bayi gibi").
//   3) Süper yönetici adına geçici "Birim / bayi aktar" anahtarı üretir.
//   4) tools/mock-company/kuvetli-birimler.json dosyasını POST /api/external/units ile yollar.
//   5) Geçici anahtarı iptal eder.
//   6) Eski sahte ÇİP birimlerini (ESKI_CIP) pasife alır; içinde aktif kişi ya da aktif alt birim
//      olan atlanır (panel kuralı). Kişiler yeni birimlere senkronla taşındıktan sonra tekrar çalıştırın.
//
// Kullanım (backend-nest klasöründe):
//   npm run seed:kuvetli
//   npm run seed:kuvetli -- --api https://anket.kurum.com   (varsayılan: .env PANEL_URL)
// Tekrar çalıştırılabilir: var olan tür ve birimler kopyalanmaz, değişen güncellenir.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';

const KOK_ADI = 'Kuvetli Ticaret';
// Sahte ÇİP'in Kuvetli ağacından önceki birim kodları
const ESKI_CIP = ['GM', 'IK', 'SAT', 'SRV', 'BLG-IST', 'BLG-ANK', 'MGZ-01', 'MGZ-02', 'MGZ-03'];
const DOSYA = resolve(process.cwd(), '../tools/mock-company/kuvetli-birimler.json');

// Dosyada geçen türler: yoksa bu ayarlarla açılır (ad eşleşmesi büyük/küçük harf duyarsız)
const TURLER: { code: string; name: string; icon: string; isDealer: boolean }[] = [
  { code: 'department', name: 'Departman', icon: 'folder', isDealer: false },
  { code: 'region', name: 'Bölge', icon: 'map', isDealer: false },
  { code: 'dealer', name: 'Bayi', icon: 'store', isDealer: true },
  { code: 'plant', name: 'Tesis', icon: 'factory', isDealer: false },
  { code: 'store', name: 'Mağaza', icon: 'store', isDealer: true },
  { code: 'buying_point', name: 'Alım-Satış Noktası', icon: 'store', isDealer: true },
  { code: 'trader', name: 'Tüccar', icon: 'briefcase', isDealer: true },
];

function arg(ad: string): string | undefined {
  const i = process.argv.indexOf(ad);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const api = (arg('--api') ?? process.env.PANEL_URL ?? '').replace(/\/+$/, '');
  if (!api) throw new Error('API adresi yok: --api https://... verin ya da .env PANEL_URL doldurun.');
  const govde = readFileSync(DOSYA, 'utf8');

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  let anahtarId: string | null = null;
  try {
    const tenant = (await client.query<{ id: string }>('SELECT id FROM sys.tenants ORDER BY id LIMIT 1')).rows[0];
    if (!tenant) throw new Error('Kiracı yok. Önce: npm run seed:admin');
    const yonetici = (
      await client.query<{ id: string }>(
        `SELECT id FROM iam.users WHERE tenant_id = $1 AND is_super_admin AND status = 'active'
           AND purged_at IS NULL ORDER BY id LIMIT 1`,
        [tenant.id],
      )
    ).rows[0];
    if (!yonetici) throw new Error('Etkin süper yönetici yok.');

    await client.query('BEGIN');
    // 1) Kök birim adı
    const kok = (
      await client.query<{ id: string; name: string; path: string }>(
        `SELECT id, name, path::text AS path FROM org.units
          WHERE tenant_id = $1 AND parent_id IS NULL ORDER BY id LIMIT 1`,
        [tenant.id],
      )
    ).rows[0];
    if (!kok) throw new Error('Kök birim yok. Önce: npm run seed:units');
    if (kok.name !== KOK_ADI) {
      await client.query(`UPDATE org.units SET name = $2 WHERE id = $1`, [kok.id, KOK_ADI]);
      await client.query(`UPDATE org.unit_history SET valid_to = now() WHERE unit_id = $1 AND valid_to IS NULL`, [kok.id]);
      await client.query(
        `INSERT INTO org.unit_history (unit_id, name, parent_id, path, valid_from, note, changed_by)
         VALUES ($1, $2, NULL, $3::ltree, now(), 'Ad değişti (seed:kuvetli)', $4)`,
        [kok.id, KOK_ADI, kok.path, yonetici.id],
      );
      console.log(`Kök birim: "${kok.name}" → "${KOK_ADI}"`);
    } else console.log(`Kök birim zaten "${KOK_ADI}".`);

    // 2) Türler: aynı adda tür varsa dokunulmaz, yoksa açılır
    for (const t of TURLER) {
      const var_ = await client.query(
        `SELECT 1 FROM org.unit_types WHERE tenant_id = $1 AND lower(name) = lower($2)`,
        [tenant.id, t.name],
      );
      if (var_.rowCount) continue;
      // Kod başka adla alınmışsa sona ek konur
      const kod = (
        await client.query(`SELECT 1 FROM org.unit_types WHERE tenant_id = $1 AND code = $2`, [tenant.id, t.code])
      ).rowCount
        ? `${t.code}_${randomBytes(2).toString('hex')}`
        : t.code;
      await client.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, is_dealer, icon) VALUES ($1, $2, $3, $4, $5)`,
        [tenant.id, kod, t.name, t.isDealer, t.icon],
      );
      console.log(`Tür açıldı: ${t.name}${t.isDealer ? ' (bayi gibi)' : ''}`);
    }

    // 3) Geçici anahtar (api-keys.service ile aynı biçim: ank_ + sha256 özeti)
    const anahtar = `ank_${randomBytes(32).toString('base64url')}`;
    anahtarId = (
      await client.query<{ id: string }>(
        `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by, expires_at)
         VALUES ($1, 'Kurulum (seed:kuvetli)', $2, $3, ARRAY['units:write'], $4, now() + interval '1 hour')
         RETURNING id::text AS id`,
        [tenant.id, anahtar.slice(0, 8), createHash('sha256').update(anahtar).digest('hex'), yonetici.id],
      )
    ).rows[0]!.id;
    await client.query('COMMIT');

    // 4) Gerçek API çağrısı
    console.log(`Gönderiliyor: POST ${api}/api/external/units`);
    const yanit = await fetch(`${api}/api/external/units`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${anahtar}`, 'Content-Type': 'application/json' },
      body: govde,
    });
    const sonuc = (await yanit.json().catch(() => null)) as Record<string, unknown> | null;
    if (!yanit.ok) throw new Error(`API HTTP ${yanit.status}: ${JSON.stringify(sonuc)}`);
    const { received, created, updated, deactivated, errors } = sonuc as {
      received: number; created: number; updated: number; deactivated: number; errors: unknown[];
    };
    console.log(`Sonuç: ${received} satır · ${created} eklendi · ${updated} güncellendi · ${deactivated} pasife alındı`);
    if (errors?.length) console.log('Hatalı satırlar:', JSON.stringify(errors, null, 2));

    // 6) Eski sahte ÇİP birimleri: derinden yüzeye (önce mağaza, sonra bölge, en son üstler)
    const eskiler = (
      await client.query<{ id: string; name: string; code: string; path: string }>(
        `SELECT id, name, code, path::text AS path FROM org.units
          WHERE tenant_id = $1 AND code = ANY($2) AND status = 'active' AND depth > 0
          ORDER BY depth DESC`,
        [tenant.id, ESKI_CIP],
      )
    ).rows;
    for (const b of eskiler) {
      const dolu = (
        await client.query<{ kisi: number; alt: number }>(
          `SELECT (SELECT count(*)::int FROM people.persons p JOIN org.units a ON a.id = p.unit_id
                     WHERE a.tenant_id = $1 AND a.path <@ $2::ltree AND p.status = 'active') AS kisi,
                  (SELECT count(*)::int FROM org.units c
                     WHERE c.tenant_id = $1 AND c.parent_id = $3 AND c.status = 'active') AS alt`,
          [tenant.id, b.path, b.id],
        )
      ).rows[0]!;
      if (dolu.kisi || dolu.alt) {
        console.log(`Atlandı: ${b.name} (${b.code}) — ${dolu.kisi} aktif kişi, ${dolu.alt} aktif alt birim`);
        continue;
      }
      await client.query(`UPDATE org.units SET status = 'passive', deactivated_at = now() WHERE id = $1`, [b.id]);
      console.log(`Pasife alındı: ${b.name} (${b.code})`);
    }
    if (!eskiler.length) console.log('Eski sahte ÇİP birimi kalmadı.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    // 5) Anahtar iptal (hata olsa da)
    if (anahtarId) await client.query(`UPDATE sys.api_keys SET revoked_at = now() WHERE id = $1`, [anahtarId]);
    client.release();
    await pool.end();
  }
}

await main();
