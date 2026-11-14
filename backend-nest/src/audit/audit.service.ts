// Denetim kaydı (audit.log) yazımı. Tablo yalnız ekleme kabul eder (audit_log_immutable
// tetikleyicisi); her satır öncekinin özetini taşır, yani hash zinciri. Zinciri uygulama
// hesaplar: hash = sha256(önceki hash + bu satırın alanları).
//
// Neden kilit: iki istek aynı anda yazarsa ikisi de aynı "önceki hash"i okuyup zinciri
// çatallandırabilir. pg_advisory_xact_lock kiracı başına yazmayı sıraya dizer; kilit
// transaction bitince kendiliğinden bırakılır.
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import type { DB, JsonObject } from '../db/types.generated.js';
import type { AuditAction } from './audit-actions.js';

/**
 * Yazılacak denetim satırı. `action` audit-actions.ts'teki listeden gelir:
 * yeni kod önce oraya eklenir, yoksa derleme durur ve çevirisi de unutulmaz.
 */
export interface AuditEntry {
  tenantId: string | number | bigint;
  actorId?: string | number | bigint | null;
  action: AuditAction;
  subjectType?: string | null;
  subjectId?: string | null;
  meta?: Record<string, unknown> | null;
  ip?: string | null;
}

// Kilit alanını audit.log'a ayıran sabit (başka advisory lock kullanımlarıyla çakışmasın).
const LOCK_ALANI = 847_201_001;

/**
 * Nesnenin anahtarlarını (iç içe olanlar dahil) alfabetik sıraya dizer.
 * Zinciri doğrulayan kod da aynı fonksiyonu kullanmalı.
 */
export function siraliJson(deger: unknown): unknown {
  if (Array.isArray(deger)) return deger.map(siraliJson);
  if (deger !== null && typeof deger === 'object') {
    const kaynak = deger as Record<string, unknown>;
    const sirali: Record<string, unknown> = {};
    for (const anahtar of Object.keys(kaynak).sort()) sirali[anahtar] = siraliJson(kaynak[anahtar]);
    return sirali;
  }
  return deger;
}

@Injectable()
export class AuditService {
  /**
   * Zincire bir satır ekler. **Transaction içinde çağrılmalı** — kilit transaction kilidi.
   * @param trx Açık transaction (db.transaction().execute(...) içinden gelen nesne).
   */
  async append(trx: Kysely<DB>, entry: AuditEntry): Promise<void> {
    const tenantId = String(entry.tenantId);

    // Bu kiracının zincirine yazmayı sıraya diz.
    // pg_advisory_xact_lock(int, int) — ikinci alan int olmalı, bu yüzden açıkça dönüştürülür.
    await sql`SELECT pg_advisory_xact_lock(${LOCK_ALANI}::int, (${tenantId}::bigint % 2147483647)::int)`.execute(
      trx,
    );

    const son = await trx
      .selectFrom('audit.log')
      .select('hash')
      .where('tenant_id', '=', tenantId)
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();

    const createdAt = new Date();
    const prevHash = son?.hash ?? null;

    // Zincirin özeti: önceki hash + bu satırın alanları. Alan sırası sabit, yoksa doğrulama bozulur.
    const govde = JSON.stringify([
      tenantId,
      entry.actorId != null ? String(entry.actorId) : null,
      entry.action,
      entry.subjectType ?? null,
      entry.subjectId ?? null,
      // jsonb anahtar sırasını saklamaz; özet sıralı biçimden hesaplanır ki veritabanından
      // geri okunan satırla aynı özet yeniden üretilebilsin (zincir doğrulanabilsin).
      siraliJson(entry.meta ?? null),
      entry.ip ?? null,
      createdAt.toISOString(),
    ]);
    const hash = createHash('sha256')
      .update(prevHash ?? Buffer.alloc(0))
      .update(govde, 'utf8')
      .digest();

    await trx
      .insertInto('audit.log')
      .values({
        tenant_id: tenantId,
        actor_id: entry.actorId != null ? String(entry.actorId) : null,
        action: entry.action,
        subject_type: entry.subjectType ?? null,
        subject_id: entry.subjectId ?? null,
        // jsonb: nesne doğrudan verilir, pg sürücüsü JSON'a çevirir.
        meta: (entry.meta ?? null) as JsonObject | null,
        ip: entry.ip ?? null,
        prev_hash: prevHash,
        hash,
        created_at: createdAt,
      })
      .execute();
  }
}
