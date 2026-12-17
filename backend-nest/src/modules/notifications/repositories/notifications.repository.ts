// Bildirim SQL'i (sys.notifications, göç 050). Aynı olay iki kez yazılmaz: (kullanıcı, dedupe_key) tekil.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

export type BildirimTuru =
  | 'dispatch_done'
  | 'results_open'
  | 'action_assigned'
  | 'action_overdue'
  | 'recurrence_skipped'
  | 'recurrence_paused'
  | 'rule_paused';

export interface YeniBildirim {
  tenantId: string;
  userId: string;
  kind: BildirimTuru;
  text: string;
  href: string | null;
  dedupeKey: string;
}

export interface BildirimSatiri {
  id: string;
  kind: BildirimTuru;
  text: string;
  href: string | null;
  createdAt: Date;
  read: boolean;
}

/** Eski olaylar bildirime dönüşmesin: tarama yalnız son 2 günün gönderimlerine bakar. */
const TARAMA_PENCERESI = sql`interval '2 days'`;

@Injectable()
export class NotificationsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async ekle(b: YeniBildirim): Promise<void> {
    await sql`
      INSERT INTO sys.notifications (tenant_id, user_id, kind, text, href, dedupe_key)
      VALUES (${b.tenantId}::bigint, ${b.userId}::bigint, ${b.kind}, ${b.text}, ${b.href}, ${b.dedupeKey})
      ON CONFLICT (user_id, dedupe_key) DO NOTHING
    `.execute(this.db);
  }

  /** Kişinin son 50 bildirimi, yeniden eskiye. */
  async liste(userId: string): Promise<BildirimSatiri[]> {
    const { rows } = await sql<BildirimSatiri>`
      SELECT id::text AS id, kind, text, href, created_at AS "createdAt", read_at IS NOT NULL AS read
        FROM sys.notifications WHERE user_id = ${userId}::bigint
       ORDER BY created_at DESC, id DESC LIMIT 50
    `.execute(this.db);
    return rows;
  }

  /** Yalnız kişinin kendi bildirimi; zaten okunduysa dokunmaz. */
  async okundu(userId: string, id: string): Promise<void> {
    await sql`
      UPDATE sys.notifications SET read_at = now()
       WHERE id = ${id}::bigint AND user_id = ${userId}::bigint AND read_at IS NULL
    `.execute(this.db);
  }

  async hepsiOkundu(userId: string): Promise<void> {
    await sql`
      UPDATE sys.notifications SET read_at = now()
       WHERE user_id = ${userId}::bigint AND read_at IS NULL
    `.execute(this.db);
  }

  /**
   * Gönderim olaylarını tarar (zamanlayıcı turunda), gönderimi oluşturana yazar:
   *   - tamamlandı: davet mesajlarının hepsi kuyruktan çıktı (gitti ya da düştü)
   *   - sonuçlar hazır: gönderim kapandı (süresi doldu ya da durduruldu)
   * `simdi` dışarıdan (zamanlayıcının saati; testler ileri alabilsin). Döner: yazılan bildirim sayısı.
   */
  async gonderimTaramasi(simdi: Date, kiraci: string | null): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      WITH tamam AS (
        INSERT INTO sys.notifications (tenant_id, user_id, kind, text, href, dedupe_key)
        SELECT w.tenant_id, w.created_by, 'dispatch_done',
               'Gönderim tamamlandı: ' || s.title || ' — ' || d.iletilen || '/' || d.toplam || ' iletildi.',
               '/gonderimler/' || w.id, 'dispatch_done:' || w.id
          FROM dist.waves w
          JOIN survey.surveys s ON s.id = w.survey_id
          CROSS JOIN LATERAL (
            SELECT count(*)::int AS toplam,
                   count(*) FILTER (WHERE i.delivery_state IN ('sent', 'delivered', 'read'))::int AS iletilen
              FROM dist.invitations i WHERE i.wave_id = w.id) d
         WHERE w.state IN ('sending', 'completed', 'stopped')
           AND w.opens_at > ${simdi}::timestamptz - ${TARAMA_PENCERESI}
           AND (${kiraci}::bigint IS NULL OR w.tenant_id = ${kiraci}::bigint)
           AND EXISTS (SELECT 1 FROM dist.messages m JOIN dist.invitations i ON i.id = m.invitation_id
                        WHERE i.wave_id = w.id AND m.kind = 'invite')
           AND NOT EXISTS (SELECT 1 FROM dist.messages m JOIN dist.invitations i ON i.id = m.invitation_id
                            WHERE i.wave_id = w.id AND m.kind = 'invite' AND m.state = 'queued')
        ON CONFLICT (user_id, dedupe_key) DO NOTHING
        RETURNING 1),
      sonuc AS (
        INSERT INTO sys.notifications (tenant_id, user_id, kind, text, href, dedupe_key)
        SELECT w.tenant_id, w.created_by, 'results_open',
               'Sonuçlar hazır: ' || s.title || '.', '/raporlar/' || w.survey_id, 'results_open:' || w.id
          FROM dist.waves w JOIN survey.surveys s ON s.id = w.survey_id
         WHERE w.state IN ('completed', 'stopped')
           -- süresi dolan: kapanış anı; durdurulan: durdurulduğu an
           AND (CASE WHEN w.state = 'completed' THEN w.closes_at ELSE w.updated_at END)
               > ${simdi}::timestamptz - ${TARAMA_PENCERESI}
           AND (${kiraci}::bigint IS NULL OR w.tenant_id = ${kiraci}::bigint)
        ON CONFLICT (user_id, dedupe_key) DO NOTHING
        RETURNING 1)
      SELECT ((SELECT count(*) FROM tamam) + (SELECT count(*) FROM sonuc))::int AS n
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }
}
