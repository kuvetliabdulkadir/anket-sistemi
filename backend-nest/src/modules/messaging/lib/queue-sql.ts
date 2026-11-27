// Kuyruğa yazan sorguların ortak parçaları (çok kanallı 27 Kasım). Kural lib/channel-choice.ts ile aynı:
// kanallar gönderimin sırasıyla (channel_order) denenir; uygunluk (izin, şablon …) GÖNDERİRKEN bakılır,
// burada yalnız adresi olan kanal seçilir (to_bidx boş olamaz).
import { sql } from 'kysely';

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
 * Hatırlatma kanalları: davetin gittiği ya da kuyrukta beklediği kanal(lar) ve adres(ler)i (`i` davet
 * takma adı). Başarısız davet mesajının kanalına hatırlatma yok (eskiden de delivery_state <> 'failed'). anahtar_eki: SMS'te '' (eski idem_key biçimi korunur), diğerinde ':kanal'.
 */
export const HATIRLATMA_KANALLARI = (i: string) => sql`
  CROSS JOIN LATERAL (
    SELECT DISTINCT gm.channel AS kanal, gm.to_bidx AS adres,
           CASE WHEN gm.channel = 'sms' THEN '' ELSE ':' || gm.channel::text END AS anahtar_eki
      FROM dist.messages gm
     WHERE gm.invitation_id = ${sql.ref(`${i}.id`)} AND gm.kind = 'invite'
       AND gm.state <> 'failed') k`;
