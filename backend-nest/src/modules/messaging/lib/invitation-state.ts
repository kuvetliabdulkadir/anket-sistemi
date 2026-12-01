// Davetin teslim durumu, kendi mesajlarının EN İYİ sonucundan hesaplanır (1 Aralık inceleme):
// okundu > iletildi > gönderildi > kuyrukta > başarısız. "Hepsine birden"de bir kanalın hatası,
// öteki kanaldan gelen "iletildi"yi ezmesin; bildirimler hangi sırayla gelirse gelsin sonuç aynı.
// Webhook (WhatsApp) ve SMS iletildi raporu kullanır; işçinin kendi güncellemeleri ayrı.
import { sql } from 'kysely';
import type { Database } from '../../../db/kysely.js';

export const davetDurumunuHesapla = (db: Database, davetId: string) =>
  sql`
    UPDATE dist.invitations i
       SET delivery_state = (
         SELECT (ARRAY['failed', 'queued', 'sent', 'delivered', 'read'])[
                  max(CASE m.state WHEN 'read' THEN 5 WHEN 'delivered' THEN 4 WHEN 'sent' THEN 3
                                   WHEN 'queued' THEN 2 ELSE 1 END)]::dist.delivery_state
           FROM dist.messages m WHERE m.invitation_id = i.id)
     WHERE i.id = ${davetId}::bigint
       AND EXISTS (SELECT 1 FROM dist.messages m WHERE m.invitation_id = i.id)
  `.execute(db);
