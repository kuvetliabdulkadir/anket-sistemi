// İşlem günlüğü okuma SQL'i. audit.log yalnız ekleme kabul eder (tetikleyici); burada
// hiçbir yazma yok — dışa aktarmanın kendi kaydını AuditService yazıyor.
//
// Süzgeçler: tarih aralığı, kullanıcı, kategori (eylem kodu önekleri), nesne arama,
// sonuç (ok/denied) ve "yalnız kendi işlemlerim".
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type RawBuilder } from 'kysely';
import { fold, likeKacir, KATLA_FROM, KATLA_TO } from '../../../common/text/text.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

/** Kolon tarafı katlama; aranan metne JS'te fold() uygulanır (bkz. common/text/text.ts). */
const katla = (ifade: RawBuilder<string>) =>
  sql<string>`translate(lower(${ifade}), ${KATLA_FROM}, ${KATLA_TO})`;

/** Günlük satırının ham hâli. */
export interface LogRow {
  id: string;
  at: Date;
  actor_id: string | null;
  user_name: string | null;
  action: string;
  subject_type: string | null;
  subject_id: string | null;
  meta: Record<string, unknown> | null;
  ip: string | null;
}

export interface LogFilter {
  from?: string;
  to?: string;
  userId?: string;
  /** Kategorinin eylem kodu önekleri; boş dizi = kategori süzgeci yok. */
  prefixes?: string[];
  q?: string;
  result?: 'ok' | 'denied';
  /** Yalnız bu kullanıcının işlemleri (admin olmayan için zorunlu). */
  onlyUserId?: string;
}

@Injectable()
export class AuditLogRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Dışa aktarmanın kendi denetim kaydı transaction içinde yazılır (hash zinciri kilidi). */
  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Süzgeç parçaları; liste, sayım ve dışa aktarma aynı kuralı kullanır. */
  private kosullar(tenantId: string, f: LogFilter) {
    const parcalar = [sql`a.tenant_id = ${tenantId}::bigint`];

    if (f.from) parcalar.push(sql`a.created_at >= ${f.from}::date`);
    // "to" dahil: o günün sonuna kadar.
    if (f.to) parcalar.push(sql`a.created_at < (${f.to}::date + 1)`);
    if (f.onlyUserId) parcalar.push(sql`a.actor_id = ${f.onlyUserId}::bigint`);
    else if (f.userId) parcalar.push(sql`a.actor_id = ${f.userId}::bigint`);

    if (f.prefixes && f.prefixes.length > 0) {
      const onekler = f.prefixes.map((o) => sql`a.action LIKE ${`${o}%`}`);
      parcalar.push(sql`(${sql.join(onekler, sql` OR `)})`);
    }
    if (f.q) {
      // Aranan metin fold() ile, kolonlar aynı kuralın SQL karşılığıyla katlanır. Küçültme
      // tek tarafta yapılırsa kurallar ayrışır ve büyük harfle arayan hiçbir şey bulamaz.
      const kalip = `%${likeKacir(fold(f.q))}%`;
      parcalar.push(
        sql`(${katla(sql`a.action`)} LIKE ${kalip}
             OR ${katla(sql`coalesce(a.subject_type, '')`)} LIKE ${kalip}
             OR ${katla(sql`coalesce(a.subject_id, '')`)} LIKE ${kalip}
             OR ${katla(sql`coalesce(u.name, '')`)} LIKE ${kalip}
             OR (a.subject_type = 'survey' AND EXISTS (
                   SELECT 1 FROM survey.surveys sv
                    WHERE sv.tenant_id = a.tenant_id AND sv.id::text = a.subject_id
                      AND ${katla(sql`sv.title`)} LIKE ${kalip})))`,
      );
    }
    if (f.result === 'denied') parcalar.push(sql`a.meta->>'result' = 'denied'`);
    if (f.result === 'ok') parcalar.push(sql`coalesce(a.meta->>'result', 'ok') <> 'denied'`);

    return sql.join(parcalar, sql` AND `);
  }

  async list(
    tenantId: string,
    f: LogFilter,
    limit: number,
    offset: number,
  ): Promise<LogRow[]> {
    const { rows } = await sql<LogRow>`
      SELECT a.id::text AS id, a.created_at AS at, a.actor_id::text AS actor_id,
             u.name AS user_name, a.action, a.subject_type, a.subject_id, a.meta,
             host(a.ip) AS ip
        FROM audit.log a
        LEFT JOIN iam.users u ON u.id = a.actor_id
       WHERE ${this.kosullar(tenantId, f)}
       ORDER BY a.id DESC
       LIMIT ${limit} OFFSET ${offset}
    `.execute(this.db);

    return rows;
  }

  /** Süzgece uyan toplam. Sınır aşıldığında sayım sınırda kesilir (sayfalama için yeterli). */
  async count(tenantId: string, f: LogFilter, limit: number): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM (
        SELECT 1
          FROM audit.log a
          LEFT JOIN iam.users u ON u.id = a.actor_id
         WHERE ${this.kosullar(tenantId, f)}
         LIMIT ${limit}
      ) s
    `.execute(this.db);

    return rows[0]?.n ?? 0;
  }

  async byId(tenantId: string, id: string): Promise<LogRow | null> {
    if (!/^\d+$/.test(id)) return null;
    const { rows } = await sql<LogRow>`
      SELECT a.id::text AS id, a.created_at AS at, a.actor_id::text AS actor_id,
             u.name AS user_name, a.action, a.subject_type, a.subject_id, a.meta,
             host(a.ip) AS ip
        FROM audit.log a
        LEFT JOIN iam.users u ON u.id = a.actor_id
       WHERE a.tenant_id = ${tenantId}::bigint AND a.id = ${id}::bigint
    `.execute(this.db);

    return rows[0] ?? null;
  }

  /** Süzgeç kutusundaki kullanıcı listesi: günlükte işlemi olan kişiler. */
  async actors(tenantId: string): Promise<{ id: string; name: string }[]> {
    const { rows } = await sql<{ id: string; name: string }>`
      SELECT DISTINCT u.id::text AS id, u.name
        FROM audit.log a
        JOIN iam.users u ON u.id = a.actor_id
       WHERE a.tenant_id = ${tenantId}::bigint
       ORDER BY u.name
       LIMIT 200
    `.execute(this.db);

    return rows;
  }

  /**
   * Saklama süresi (gün). sys.settings'teki retention.audit_days; yoksa şemadaki
   * varsayılan 730 kullanılır (en az 365 olmak zorunda, bkz. 013_retention_functions).
   */
  async auditDays(tenantId: string): Promise<number | null> {
    const { rows } = await sql<{ value: string | null }>`
      SELECT value::text AS value FROM sys.settings
       WHERE tenant_id = ${tenantId}::bigint AND key = 'retention.audit_days'
    `.execute(this.db);

    const value = rows[0]?.value?.replace(/"/g, '');
    if (value === '0') return null;
    const sayi = Number(value);
    return Number.isFinite(sayi) && sayi >= 365 ? sayi : 730;
  }
}
