// Kuyruğa yazan sorguların ortak parçaları (çok kanallı 27 Kasım). Kural lib/channel-choice.ts ile aynı:
// kanallar gönderimin sırasıyla (channel_order) denenir; uygunluk (izin, şablon …) GÖNDERİRKEN bakılır,
// burada yalnız adresi olan kanal seçilir (to_bidx boş olamaz).
import { sql, type Kysely } from 'kysely';
import type { DB } from '../../../db/types.generated.js';

/**
 * Davet kanalları: `w` gönderim, `p` kişi takma adıyla. sequential → adresi olan İLK kanal,
 * all → adresi olan HER kanal. Sütunlar: kanal (dist.channel), adres (to_bidx), anahtar_eki.
 * anahtar_eki: all modda idem_key kanala göre ayrışsın ('' ya da ':kanal').
 */
export const DAVET_KANALLARI = (w: string, p: string) => sql`
  CROSS JOIN LATERAL (
    SELECT x.kanal::dist.channel AS kanal,
           CASE x.kanal WHEN 'email' THEN ${sql.ref(`${p}.email_bidx`)} ELSE ${sql.ref(`${p}.phone_bidx`)} END AS adres,
           CASE WHEN ${sql.ref(`${w}.send_mode`)} = 'all' THEN ':' || x.kanal ELSE '' END AS anahtar_eki
      FROM unnest(${sql.ref(`${w}.channel_order`)}) WITH ORDINALITY AS x(kanal, sira)
     WHERE CASE x.kanal WHEN 'email' THEN ${sql.ref(`${p}.email_bidx`)} ELSE ${sql.ref(`${p}.phone_bidx`)} END IS NOT NULL
     ORDER BY x.sira
     LIMIT CASE WHEN ${sql.ref(`${w}.send_mode`)} = 'all' THEN 3 ELSE 1 END) k`;

/**
 * Takip mesajı (hatırlatma, süre uzatma bildirimi, yeniden gönder) kanalları (`i` davet takma adı):
 * davetteki kuralla ve kişinin GÜNCEL adresinden seçilir; izin ve engele gönderirken güncel kayda göre
 * bakılır (sequential modda uygun değilse sıradaki kanala geçilir). Sonradan düzeltilen numara / e-posta
 * ya da sonradan verilen izin böylece kullanılır. Sütunlar: kanal, adres, anahtar_eki ve tur:
 * davet hiç ulaşmadıysa (bütün davet mesajları başarısız) 'invite' (ilk davet metni), yoksa 'reminder'.
 */
export const TAKIP_KANALLARI = (i: string) => sql`
  JOIN dist.waves tw ON tw.id = ${sql.ref(`${i}.wave_id`)}
  JOIN people.persons tp ON tp.id = ${sql.ref(`${i}.person_id`)}
  ${DAVET_KANALLARI('tw', 'tp')}
  CROSS JOIN LATERAL (
    SELECT CASE WHEN EXISTS (SELECT 1 FROM dist.messages gm
                              WHERE gm.invitation_id = ${sql.ref(`${i}.id`)} AND gm.kind = 'invite' AND gm.state <> 'failed')
                THEN 'reminder' ELSE 'invite' END AS tur) tt`;

/** Takipte ilk davet metni giden (daveti hiç ulaşmamış) davetler yeniden "kuyrukta" görünür. */
export async function davetKuyrukta(
  trx: Kysely<DB>,
  satirlar: readonly { invitation_id: string; kind: string }[],
): Promise<void> {
  const ids = [...new Set(satirlar.filter((x) => x.kind === 'invite').map((x) => x.invitation_id))];
  if (!ids.length) return;
  await sql`
    UPDATE dist.invitations SET delivery_state = 'queued'
     WHERE id = ANY(${ids}::bigint[]) AND delivery_state = 'failed'
  `.execute(trx);
}
