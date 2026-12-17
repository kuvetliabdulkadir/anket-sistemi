// Portal bağlantısı ve talep SQL'i (göç 064).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';
import { DATABASE } from '../../db/db.module.js';
import type { Database } from '../../db/kysely.js';
import type { DB } from '../../db/types.generated.js';

export interface BaglantiSatiri {
  id: string; tenant_id: string; driver: 'sandbox' | 'http'; base_url: string | null; create_path: string;
  status_path: string; auth_kind: 'none' | 'bearer' | 'header'; auth_header: string | null;
  secret_enc: Buffer | null; secret_last4: string | null; webhook_secret_enc: Buffer | null;
  webhook_last4: string | null; enabled: boolean; poll_enabled: boolean; closed_statuses: string[];
}
export interface TalepSatiri {
  id: string; tenant_id: string; action_id: string; state: 'pending' | 'sent' | 'failed' | 'closed';
  external_id: string | null; attempts: number; last_error: string | null;
}
const BAGLANTI = sql`id::text AS id, tenant_id::text AS tenant_id, driver, base_url, create_path, status_path, auth_kind,
  auth_header, secret_enc, secret_last4, webhook_secret_enc, webhook_last4, enabled, poll_enabled, closed_statuses`;
const TALEP = sql`id::text AS id, tenant_id::text AS tenant_id, action_id::text AS action_id, state, external_id, attempts, last_error`;
const PORTAL_AYAR_KILIDI = 847_201_002;
/** K2: üst üste kalıcı yoklama hatası sınırı (5 dk arayla ≈ 40 dk) */
export const YOKLAMA_SINIRI = 8;

@Injectable()
export class PortalRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async baglanti(tenantId: string, db = this.db): Promise<BaglantiSatiri | null> {
    const { rows } = await sql<BaglantiSatiri>`SELECT ${BAGLANTI} FROM act.portal_connections WHERE tenant_id = ${tenantId}::bigint`.execute(db);
    return rows[0] ?? null;
  }

  async kayitIcinBaglanti(trx: Transaction<DB>, tenantId: string): Promise<BaglantiSatiri | null> {
    // Portal satırı henüz yokken de aynı kurumun ayar kayıtlarını sıraya koy.
    await sql`SELECT pg_advisory_xact_lock(${PORTAL_AYAR_KILIDI}::int, (${tenantId}::bigint % 2147483647)::int)`.execute(trx);
    return this.baglanti(tenantId, trx);
  }
  async baglantiKimlikle(id: string): Promise<BaglantiSatiri | null> {
    const { rows } = await sql<BaglantiSatiri>`SELECT ${BAGLANTI} FROM act.portal_connections WHERE id = ${id}::bigint`.execute(this.db);
    return rows[0] ?? null;
  }

  /** Portal anahtarında undefined korur, null siler. Boş webhook anahtarı mevcut değeri korur. */
  async kaydet(trx: Transaction<DB>, v: {
    tenantId: string; driver: string; baseUrl: string | null; createPath: string; statusPath: string; authKind: string;
    authHeader: string | null; enabled: boolean; pollEnabled: boolean; closedStatuses: string[] | null;
    secret: { enc: Buffer; last4: string | null } | null | undefined; webhook: { enc: Buffer; last4: string | null } | null;
  }): Promise<void> {
    const anahtarDegisti = v.secret !== undefined;
    await sql`
      INSERT INTO act.portal_connections (tenant_id, driver, base_url, create_path, status_path, auth_kind, auth_header,
                                          enabled, poll_enabled, secret_enc, secret_last4, webhook_secret_enc, webhook_last4, closed_statuses)
      VALUES (${v.tenantId}::bigint, ${v.driver}, ${v.baseUrl}, ${v.createPath}, ${v.statusPath}, ${v.authKind}, ${v.authHeader},
              ${v.enabled}, ${v.pollEnabled}, ${v.secret?.enc ?? null}, ${v.secret?.last4 ?? null},
              ${v.webhook?.enc ?? null}, ${v.webhook?.last4 ?? null},
              COALESCE(${v.closedStatuses}::text[], ARRAY['closed','done','resolved','kapandi','kapali','cozuldu']))
      ON CONFLICT (tenant_id) DO UPDATE SET driver = EXCLUDED.driver, base_url = EXCLUDED.base_url,
        create_path = EXCLUDED.create_path, status_path = EXCLUDED.status_path, auth_kind = EXCLUDED.auth_kind,
        auth_header = EXCLUDED.auth_header, enabled = EXCLUDED.enabled, poll_enabled = EXCLUDED.poll_enabled,
        closed_statuses = CASE WHEN ${v.closedStatuses}::text[] IS NULL THEN act.portal_connections.closed_statuses ELSE EXCLUDED.closed_statuses END,
        secret_enc = CASE WHEN ${anahtarDegisti} THEN EXCLUDED.secret_enc ELSE act.portal_connections.secret_enc END,
        secret_last4 = CASE WHEN ${anahtarDegisti} THEN EXCLUDED.secret_last4 ELSE act.portal_connections.secret_last4 END,
        webhook_secret_enc = COALESCE(EXCLUDED.webhook_secret_enc, act.portal_connections.webhook_secret_enc),
        webhook_last4 = CASE WHEN EXCLUDED.webhook_secret_enc IS NULL THEN act.portal_connections.webhook_last4 ELSE EXCLUDED.webhook_last4 END,
        updated_at = now()
    `.execute(trx);
  }

  /** Aksiyon için talep kuyruğa alınır (bir kez); kapanmış/iptal aksiyon kuyruğa girmez. */
  async kuyrugaAl(tenantId: string, actionId: string): Promise<void> {
    await sql`
      INSERT INTO act.portal_tickets (tenant_id, action_id)
      SELECT a.tenant_id, a.id FROM act.actions a
       WHERE a.id = ${actionId}::bigint AND a.tenant_id = ${tenantId}::bigint AND a.state NOT IN ('done', 'cancelled')
      ON CONFLICT (action_id) DO NOTHING
    `.execute(this.db);
  }
  /** Gönderilecek (bekleyen) ve yoklanacak (açılmış) talepler; kiracı verilmişse yalnız o kurum */
  async bekleyenler(tenantId: string | null, sinir = 50): Promise<TalepSatiri[]> {
    const { rows } = await sql<TalepSatiri>`
      SELECT ${TALEP} FROM act.portal_tickets
       WHERE state IN ('pending', 'sent') AND next_try_at <= now()
         AND (${tenantId}::bigint IS NULL OR tenant_id = ${tenantId}::bigint)
       ORDER BY (state = 'pending') DESC, next_try_at LIMIT ${sinir}
    `.execute(this.db);
    return rows;
  }

  /** Kuraldan/otomatik açılmış ama kuyruğa düşmemiş (kuyruğa yazma hatası) son 7 günün AÇIK aksiyonları.
   *  Yalnız portal bağlantısı açık kurumlar: kapalı kurumun satırları ilk sıraları tutup diğerlerini tıkamasın. */
  async kuyruksuzAksiyonlar(tenantId: string | null, sinir = 100): Promise<{ tenant_id: string; id: string }[]> {
    const { rows } = await sql<{ tenant_id: string; id: string }>`
      SELECT a.tenant_id::text AS tenant_id, a.id::text AS id FROM act.actions a
       WHERE a.source IN ('rule', 'auto') AND a.created_at > now() - interval '7 days'
         AND a.state NOT IN ('done', 'cancelled')
         AND EXISTS (SELECT 1 FROM act.portal_connections c WHERE c.tenant_id = a.tenant_id AND c.enabled)
         AND (${tenantId}::bigint IS NULL OR a.tenant_id = ${tenantId}::bigint)
         AND NOT EXISTS (SELECT 1 FROM act.portal_tickets t WHERE t.action_id = a.id)
       ORDER BY a.id LIMIT ${sinir}
    `.execute(this.db);
    return rows;
  }
  async talepAksiyonla(actionId: string): Promise<TalepSatiri | null> {
    const { rows } = await sql<TalepSatiri>`SELECT ${TALEP} FROM act.portal_tickets WHERE action_id = ${actionId}::bigint`.execute(this.db);
    return rows[0] ?? null;
  }
  async talepDisKimlikle(tenantId: string, externalId: string): Promise<TalepSatiri | null> {
    const { rows } = await sql<TalepSatiri>`
      SELECT ${TALEP} FROM act.portal_tickets WHERE tenant_id = ${tenantId}::bigint AND external_id = ${externalId}
    `.execute(this.db);
    return rows[0] ?? null;
  }
  /** Gönderim sonucu: başarılıysa 'sent' (yoklama 5 dk sonra), hatada deneme+1 ve gecikmeli tekrar; kalıcı hatada 'failed' */
  async gonderildi(id: string, externalId: string): Promise<void> {
    await sql`UPDATE act.portal_tickets SET state = 'sent', external_id = ${externalId}, attempts = 0, -- yoklama hatası sayacı sıfırdan başlar (K2)
              last_error = NULL, next_try_at = now() + interval '5 minutes' WHERE id = ${id}::bigint`.execute(this.db);
  }
  /** Aksiyon portala gitmeden kapandı/iptal edildi: talep açılmaz, kuyruktan düşer */
  async vazgec(id: string): Promise<void> {
    await sql`UPDATE act.portal_tickets SET state = 'failed', last_error = 'ACTION_CLOSED' WHERE id = ${id}::bigint AND state = 'pending'`.execute(this.db);
  }
  async basarisiz(id: string, mesaj: string, kalici: boolean, deneme: number): Promise<void> {
    const bitti = kalici || deneme >= 8;
    await sql`UPDATE act.portal_tickets SET state = ${bitti ? 'failed' : 'pending'}, attempts = attempts + 1,
              last_error = ${mesaj.slice(0, 300)},
              next_try_at = now() + (interval '1 minute' * power(2, LEAST(${deneme}, 6)))
              WHERE id = ${id}::bigint`.execute(this.db);
  }
  /** Yoklama yapıldı (ya da atlandı): sonraki 5 dk sonra; başarılı yoklamada (temizle) eski hata silinir */
  async yoklandi(id: string, temizle = false): Promise<void> {
    await sql`UPDATE act.portal_tickets SET next_try_at = now() + interval '5 minutes',
              last_error = CASE WHEN ${temizle} THEN NULL ELSE last_error END,
              attempts = CASE WHEN ${temizle} THEN 0 ELSE attempts END
              WHERE id = ${id}::bigint`.execute(this.db);
  }
  /**
   * Yoklama hata verdi: hata yazılır, sonraki deneme 5 dk sonra (her dakika aynı isteği atmasın).
   * K2: kalıcı hata (4xx, ör. 404 "talep yok") deneme sayar; YOKLAMA_SINIRI kez üst üste olunca
   * talep 'failed' olur ve yoklanmaz (aksiyon açık kalır, elle kapatılır). Geçici hata saymaz.
   */
  async yoklamaHatasi(id: string, mesaj: string, kalici = false): Promise<void> {
    await sql`UPDATE act.portal_tickets
                 SET next_try_at = now() + interval '5 minutes', last_error = ${mesaj.slice(0, 300)},
                     attempts = attempts + ${kalici ? 1 : 0},
                     state = CASE WHEN ${kalici} AND attempts + 1 >= ${YOKLAMA_SINIRI} THEN 'failed' ELSE state END
               WHERE id = ${id}::bigint`.execute(this.db);
  }

  /** K1: portal değişti; eski portalda açılmış (gönderilmiş, kapanmamış) talepler bırakılır. */
  async eskiPortalTalepleri(trx: Transaction<DB>, tenantId: string): Promise<void> {
    await sql`UPDATE act.portal_tickets SET state = 'failed', last_error = 'Portal bağlantısı değişti; talep eski portalda kaldı'
               WHERE tenant_id = ${tenantId}::bigint AND state = 'sent'`.execute(trx);
  }

  /** Talep için açılacak aksiyon bilgisi (portala giden gövde) */
  async aksiyonBilgisi(actionId: string) {
    const { rows } = await sql<{
      title: string; description: string | null; priority: string; due_on: string | null;
      unit_name: string | null; owner_name: string; owner_email: string | null; state: string; survey_id: string | null;
    }>`
      SELECT a.state::text AS state, a.survey_id::text AS survey_id, a.title, a.description, a.priority::text AS priority, to_char(a.due_on, 'YYYY-MM-DD') AS due_on,
             un.name AS unit_name, u.name AS owner_name, u.email AS owner_email
        FROM act.actions a JOIN iam.users u ON u.id = a.owner_id LEFT JOIN org.units un ON un.id = a.unit_id
       WHERE a.id = ${actionId}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Talebi kapatır ve aksiyonu 'tamamlandı' yapar (zaten tamam/iptalse dokunmaz). true: aksiyon kapandı. */
  /** actorId: kapatan kullanıcı (sahte portal); webhook'ta yok → kayıt aksiyon sorumlusu adına düşer */
  async kapat(ticketId: string, tenantId: string, kaynak: string, actorId?: string): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      await sql`UPDATE act.portal_tickets SET state = 'closed', closed_at = now(), last_error = NULL WHERE id = ${ticketId}::bigint`.execute(trx);
      // Önceki durum, güncellemeden önceki satırdan (eski) okunur: gelişme kaydı "Sürüyor → Tamamlandı" gibi gerçek değeri yazar
      const { rows } = await sql<{ id: string; owner_id: string; prev: string }>`
        UPDATE act.actions a SET state = 'done', done_at = now(), updated_at = now()
          FROM act.portal_tickets t, act.actions eski
         WHERE t.id = ${ticketId}::bigint AND a.id = t.action_id AND a.tenant_id = ${tenantId}::bigint
           AND eski.id = a.id AND a.state NOT IN ('done', 'cancelled')
        RETURNING a.id::text AS id, a.owner_id::text AS owner_id, eski.state::text AS prev
      `.execute(trx);
      if (!rows[0]) return false;
      const changes = JSON.stringify({ state: [rows[0].prev, 'done'] });
      await sql`
        INSERT INTO act.updates (action_id, author_id, note, changes)
        VALUES (${rows[0].id}::bigint, ${actorId ?? rows[0].owner_id}::bigint, ${`Portalda kapatıldı (${kaynak}).`}, ${changes}::jsonb)
      `.execute(trx);
      return true;
    });
  }
}
