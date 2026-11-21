// Ayarların SQL'i. Değerler sys.settings'te (tenant_id, key) → jsonb.
//
// Okuma: istenen anahtarlar tek sorguda. Yazma: upsert, updated_at tazelenir.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

@Injectable()
export class SettingsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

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
  async publicLogo(): Promise<unknown> {
    const { rows } = await sql<{ value: unknown }>`
      SELECT s.value FROM sys.settings s
       WHERE s.key = 'general.logo'
         AND s.tenant_id = (SELECT id FROM sys.tenants ORDER BY id LIMIT 1)
    `.execute(this.db);
    return rows[0]?.value ?? null;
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
   * Yaklaşan kalıcı silmeler: pasife alınmış kayıtlardan süresi dolmak üzere olanlar.
   * "Üzere" = saklama süresi + 30 günlük uyarı penceresi (tasarım: silinmeden 30 gün
   * önce panelde uyarı listesi).
   *
   * Kişi ve kullanıcı sayılır; anket/yanıt tabloları Faz 2–3'te dolacak.
   */
  async upcoming(
    tenantId: string,
    gun: { people: number; users: number },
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
