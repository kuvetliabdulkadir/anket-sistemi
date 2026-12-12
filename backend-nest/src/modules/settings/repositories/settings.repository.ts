// Ayarların SQL'i. Değerler sys.settings'te (tenant_id, key) → jsonb.
//
// Okuma: istenen anahtarlar tek sorguda. Yazma: upsert, updated_at tazelenir.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { photoPolicy } from '../photo-policy.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

@Injectable()
export class SettingsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  photos(tenant: string) {
    return photoPolicy(this.db, tenant);
  }

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Verilen anahtarların değerleri. Bulunmayan anahtar haritada hiç yer almaz. */
  async get(tenantId: string, keys: readonly string[]): Promise<Map<string, unknown>> {
    if (keys.length === 0) return new Map();
    const { rows } = await sql<{ key: string; value: unknown }>`
      SELECT key, value FROM sys.settings
       WHERE tenant_id = ${tenantId}::bigint AND key = ANY(${[...keys]}::text[])
    `.execute(this.db);

    return new Map(rows.map((r) => [r.key, r.value]));
  }

  /**
   * Girişsiz ekranların (giriş, doldurma) logosu. Kurulum tek kurumlu (on-prem): ilk kurumun
   * logosu okunur. Çok kurumlu kullanımda bu uç kurumu alan adından bulmalı.
   */
  async publicLogo(koyu = false): Promise<unknown> {
    const anahtar = koyu ? 'general.logo_dark' : 'general.logo';
    const { rows } = await sql<{ value: unknown }>`
      SELECT s.value FROM sys.settings s
       WHERE s.key = ${anahtar}
         AND s.tenant_id = (SELECT id FROM sys.tenants ORDER BY id LIMIT 1)
    `.execute(this.db);
    return rows[0]?.value ?? null;
  }

  /** Girişsiz marka ucu için şirket adı (tek kurum); kaydedilmemişse null. */
  async publicCompanyName(): Promise<string | null> {
    const { rows } = await sql<{ ad: string | null }>`
      SELECT s.value #>> '{}' AS ad FROM sys.settings s
       WHERE s.key = 'general.company_name'
         AND s.tenant_id = (SELECT id FROM sys.tenants ORDER BY id LIMIT 1)
    `.execute(this.db);
    return rows[0]?.ad ?? null;
  }

  /** Anahtarları yazar (varsa üstüne). Değer jsonb olarak saklanır. */
  async set(
    trx: Kysely<DB>,
    tenantId: string,
    degerler: Record<string, unknown>,
  ): Promise<void> {
    for (const [key, value] of Object.entries(degerler)) {
      await sql`
        INSERT INTO sys.settings (tenant_id, key, value)
        VALUES (${tenantId}::bigint, ${key}, ${JSON.stringify(value)}::jsonb)
        ON CONFLICT (tenant_id, key)
          DO UPDATE SET value = EXCLUDED.value, updated_at = now()
      `.execute(trx);
    }
  }

  /**
   * Saklama süresi dolan pasif kişi ve kullanıcılar (kurum başına). Süre sys.settings'ten (gün),
   * yoksa 365; en az 365 (ekrandaki en az 1 yıl kuralı). Bir turda en çok 1000 kayıt.
   */
  async sureDolanlar(
    simdi: Date,
    kiraci: string | null,
  ): Promise<{ tenantId: string; kind: 'people' | 'users'; id: string }[]> {
    const gun = (anahtar: string) => sql`coalesce(
      (SELECT (s.value #>> '{}')::numeric::int FROM sys.settings s
        WHERE s.tenant_id = t.id AND s.key = ${anahtar}), 365)`;
    const { rows } = await sql<{ tenantId: string; kind: 'people' | 'users'; id: string }>`
      WITH ayar AS (
        SELECT t.id AS tenant_id, ${gun('retention.person_days')} AS kisi, ${gun('retention.user_days')} AS kul
          FROM sys.tenants t WHERE (${kiraci}::bigint IS NULL OR t.id = ${kiraci}::bigint))
      (SELECT p.tenant_id::text AS "tenantId", 'people' AS kind, p.id::text AS id
         FROM people.persons p JOIN ayar a ON a.tenant_id = p.tenant_id
        WHERE p.status = 'passive' AND p.purged_at IS NULL AND p.deactivated_at IS NOT NULL
          AND a.kisi <> 0 AND p.deactivated_at <= ${simdi}::timestamptz - make_interval(days => greatest(365, a.kisi))
        LIMIT 1000)
      UNION ALL
      (SELECT u.tenant_id::text, 'users', u.id::text
         FROM iam.users u JOIN ayar a ON a.tenant_id = u.tenant_id
        WHERE u.status = 'passive' AND u.purged_at IS NULL AND u.deactivated_at IS NOT NULL
          AND a.kul <> 0 AND u.deactivated_at <= ${simdi}::timestamptz - make_interval(days => greatest(365, a.kul))
        LIMIT 1000)
    `.execute(this.db);
    return rows;
  }

  /** Kimliksizleştirme (013/039'daki fonksiyonlar): satır kalır, kişisel bilgi silinir. */
  async kimliksizlestir(
    trx: Kysely<DB>,
    kisiler: string[],
    kullanicilar: string[],
  ): Promise<void> {
    if (kisiler.length)
      await sql`SELECT people.purge_person(x) FROM unnest(${kisiler}::bigint[]) AS x`.execute(trx);
    if (kullanicilar.length)
      await sql`SELECT iam.purge_user(x) FROM unnest(${kullanicilar}::bigint[]) AS x`.execute(trx);
  }

  /**
   * Saklama süresi dolan Excel içe aktarma partileri: varsayılan 30 gün (`retention.import_days`,
   * en az 1 gün). Yalnız uygulanmış/başarısız partiler; bekleyenlere dokunulmaz. Yalnız hâlâ ham veri (`raw <> '{}'`) barındıran partiler döner.
   */
  async sureDolanImportPartileri(
    simdi: Date,
    kiraci: string | null,
  ): Promise<{ tenantId: string; batchId: string }[]> {
    const { rows } = await sql<{ tenantId: string; batchId: string }>`
      WITH ayar AS (
        SELECT t.id AS tenant_id,
               greatest(1, coalesce(
                 (SELECT (s.value #>> '{}')::numeric::int FROM sys.settings s
                   WHERE s.tenant_id = t.id AND s.key = 'retention.import_days'), 30)) AS gun
          FROM sys.tenants t
         WHERE (${kiraci}::bigint IS NULL OR t.id = ${kiraci}::bigint)
      )
      SELECT b.tenant_id::text AS "tenantId", b.id::text AS "batchId"
        FROM people.import_batches b
        JOIN ayar a ON a.tenant_id = b.tenant_id
       WHERE b.created_at <= ${simdi}::timestamptz - make_interval(days => a.gun)
         AND b.state IN ('applied', 'failed') -- bekleyen (validating/ready) parti hâlâ uygulanabilir: ham satırı gerekli
         AND EXISTS (
           SELECT 1 FROM people.import_rows r
            WHERE r.batch_id = b.id AND r.raw <> '{}'::jsonb
         )
       ORDER BY b.id
       LIMIT 200
    `.execute(this.db);
    return rows;
  }

  /** Verilen partilerin ham Excel satırlarını (`raw`) boşaltır; parti geçmişi ve sayılar kalır. */
  async hamImportSatirlariniTemizle(
    trx: Kysely<DB>,
    batchIds: string[],
  ): Promise<number> {
    if (batchIds.length === 0) return 0;
    const r = await sql`
      UPDATE people.import_rows
         SET raw = '{}'::jsonb
       WHERE batch_id = ANY(${batchIds}::bigint[])
         AND raw <> '{}'::jsonb
    `.execute(trx);
    return Number(r.numAffectedRows ?? 0);
  }

  /**
   * Yaklaşan kalıcı silmeler: pasife alınmış kayıtlardan süresi dolmak üzere olanlar.
   * "Üzere" = saklama süresi + 30 günlük uyarı penceresi (tasarım: silinmeden 30 gün
   * önce panelde uyarı listesi).
   *
   * Kişi ve kullanıcı sayılır; anket/yanıt tabloları Faz 2–3'te dolacak.
   */
  async upcoming(
    tenantId: string,
    gun: { people: number | null; users: number | null },
  ): Promise<{ kind: 'people' | 'users'; count: number; purge_at: Date }[]> {
    const { rows } = await sql<{ kind: 'people' | 'users'; count: number; purge_at: Date }>`
      SELECT 'people'::text AS kind, count(*)::int AS count,
             min(p.deactivated_at) + (${gun.people} || ' days')::interval AS purge_at
        FROM people.persons p
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.status = 'passive' AND p.purged_at IS NULL
         AND p.deactivated_at < now() - ((${gun.people} - 30) || ' days')::interval
      HAVING count(*) > 0
      UNION ALL
      SELECT 'users'::text AS kind, count(*)::int AS count,
             min(u.deactivated_at) + (${gun.users} || ' days')::interval AS purge_at
        FROM iam.users u
       WHERE u.tenant_id = ${tenantId}::bigint
         AND u.status = 'passive' AND u.purged_at IS NULL
         AND u.deactivated_at < now() - ((${gun.users} - 30) || ' days')::interval
      HAVING count(*) > 0
    `.execute(this.db);

    return rows;
  }
}
