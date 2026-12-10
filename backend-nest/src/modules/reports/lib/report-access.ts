// Anket bazında rapor erişimi (göç 075) — TEK KURAL, TEK YER.
// Rapor verisini okuyan her sorgu (rapor uçları, liste, Genel Bakış, karşılaştırma) bu koşulu ekler;
// birim kapsamı (kapsamSql) ayrıca ve aynen uygulanır. Kural:
//   - standard   → herkese açık kapı (izin + birim kapsamı belirler)
//   - restricted → yalnız sahip ve report_viewers listesindekiler
// Süper yönetici kuraldan muaftır (2026-12-10 kararı: her raporu görür, erişimi düzenler).
// Sistem oturumu (zamanlayıcının otomatik aksiyon taraması) kuraldan muaftır. Yalnız bu dosyadaki
// fabrika üretebilir: nesne bellekte işaretlenir, istekten gelen oturum asla işaretli olamaz.
import { sql, type RawBuilder } from 'kysely';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';

export type RaporErisimi = 'standard' | 'restricted';

/** Sorguya giren kimlik: kullanıcı + sistem mi + süper yönetici mi. */
export interface RaporKimi {
  userId: string;
  sistem: boolean;
  /** Verilmezse sorgu kullanıcı kaydından bakar */
  superAdmin?: boolean;
}

const sistemOturumlari = new WeakSet<SessionUser>();

/** Zamanlayıcı için sistem oturumu: kurumun tüm kapsamını görür, gerçek kullanıcı değildir. */
export function sistemOturumu(tenantId: string): SessionUser {
  const o: SessionUser = {
    sessionId: '0', userId: '0', tenantId, name: 'Sistem', email: null, isSuperAdmin: true,
    mustChangePassword: false, stepupAt: null, codeStepupAt: null, totpConfirmed: false, totpPending: false,
  };
  sistemOturumlari.add(o);
  return o;
}

export function raporKimi(user: SessionUser): RaporKimi {
  return { userId: user.userId, sistem: sistemOturumlari.has(user), superAdmin: user.isSuperAdmin };
}

/**
 * "Bu kişi bu anketin raporuna kapıdan girebilir mi" koşulu. `anketId`: sorgudaki anket kimliği
 * ifadesi (ör. sql`s.id`, sql`x.survey_id`). Birim kapsamı bunun YERİNE değil, YANINA konur.
 */
export function raporErisimSql(kim: RaporKimi, anketId: RawBuilder<unknown>): RawBuilder<unknown> {
  if (kim.sistem || kim.superAdmin) return sql`TRUE`;
  // superAdmin bilinmiyorsa (yalnız kimlik verilen çağrılar) veritabanından bakılır
  return sql`EXISTS (
    SELECT 1 FROM survey.surveys es
     WHERE es.id = ${anketId}
       AND (es.report_access = 'standard' OR es.owner_id = ${kim.userId}::bigint
            OR EXISTS (SELECT 1 FROM survey.report_viewers ev
                        WHERE ev.survey_id = es.id AND ev.user_id = ${kim.userId}::bigint)
            OR EXISTS (SELECT 1 FROM iam.users eu
                        WHERE eu.id = ${kim.userId}::bigint AND eu.is_super_admin)))`;
}
