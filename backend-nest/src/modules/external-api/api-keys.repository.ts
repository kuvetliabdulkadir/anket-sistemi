// API anahtarı SQL'i (göç 066). Anahtar yalnız özetiyle aranır.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../db/db.module.js';
import type { Database } from '../../db/kysely.js';
import type { DB } from '../../db/types.generated.js';

export interface AnahtarSatiri {
  id: string; name: string; prefix: string; scopes: string[]; createdAt: string;
  expiresAt: string | null; revokedAt: string | null; lastUsedAt: string | null;
}
export interface AnahtarKimligi { id: string; tenantId: string; createdBy: string; scopes: string[] }

@Injectable()
export class ApiKeysRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async list(tenantId: string): Promise<AnahtarSatiri[]> {
    const { rows } = await sql<AnahtarSatiri>`
      SELECT id::text AS id, name, prefix, scopes, created_at::text AS "createdAt", expires_at::text AS "expiresAt",
             revoked_at::text AS "revokedAt", last_used_at::text AS "lastUsedAt"
        FROM sys.api_keys WHERE tenant_id = ${tenantId}::bigint ORDER BY id DESC
    `.execute(this.db);
    return rows;
  }

  async insert(trx: Kysely<DB>, v: { tenantId: string; userId: string; name: string; prefix: string; hash: string; scopes: string[]; expiresAt: Date | null }): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by, expires_at)
      VALUES (${v.tenantId}::bigint, ${v.name}, ${v.prefix}, ${v.hash}, ${v.scopes}::text[], ${v.userId}::bigint, ${v.expiresAt})
      RETURNING id::text AS id
    `.execute(trx);
    return rows[0].id;
  }

  /** İptal: yalnız o kurumun, henüz iptal edilmemiş anahtarı. Bulunduysa true. */
  async revoke(trx: Kysely<DB>, tenantId: string, id: string): Promise<boolean> {
    const { rows } = await sql`
      UPDATE sys.api_keys SET revoked_at = now()
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint AND revoked_at IS NULL RETURNING 1
    `.execute(trx);
    return rows.length > 0;
  }

  /**
   * Geçerli anahtar: iptal edilmemiş, süresi dolmamış VE açan kullanıcı hâlâ aynı kurumda
   * aktif süper yönetici (anahtar onun adına süper yönetici olarak çalışır). Kullanım zamanı
   * en çok dakikada bir yazılır.
   */
  async bul(hash: string): Promise<AnahtarKimligi | null> {
    const { rows } = await sql<AnahtarKimligi>`
      UPDATE sys.api_keys k SET last_used_at = CASE WHEN k.last_used_at IS NULL OR k.last_used_at < now() - interval '1 minute'
                                                    THEN now() ELSE k.last_used_at END
        FROM iam.users u
       WHERE k.key_hash = ${hash} AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now())
         AND u.id = k.created_by AND u.tenant_id = k.tenant_id
         AND u.status = 'active' AND u.is_super_admin AND u.purged_at IS NULL
      RETURNING k.id::text AS id, k.tenant_id::text AS "tenantId", k.created_by::text AS "createdBy", k.scopes
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Geçersiz anahtarın neden geçersiz olduğu (iptal / süre / sahibi yetkisiz); hiç yoksa null. */
  async gecersizNeden(
    hash: string,
  ): Promise<{ id: string; tenantId: string; neden: string } | null> {
    const { rows } = await sql<{ id: string; tenantId: string; neden: string }>`
      SELECT k.id::text AS id, k.tenant_id::text AS "tenantId",
             CASE WHEN k.revoked_at IS NOT NULL THEN 'Anahtar iptal edilmiş'
                  WHEN k.expires_at IS NOT NULL AND k.expires_at <= now() THEN 'Anahtarın süresi dolmuş'
                  ELSE 'Anahtarı açan kullanıcı artık yetkili değil' END AS neden
        FROM sys.api_keys k WHERE k.key_hash = ${hash}
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /**
   * Kullanıcının açtığı tüm geçerli anahtarları kalıcı iptal eder (pasife alma, adminliğin
   * düşmesi). Yeniden yetki verilse de eski anahtarlar dönmez. İptal edilen sayı döner.
   */
  async revokeAllOf(trx: Kysely<DB>, tenantId: string, userId: string): Promise<number> {
    const { rows } = await sql`
      UPDATE sys.api_keys SET revoked_at = now()
       WHERE tenant_id = ${tenantId}::bigint AND created_by = ${userId}::bigint AND revoked_at IS NULL RETURNING 1
    `.execute(trx);
    return rows.length;
  }
}
