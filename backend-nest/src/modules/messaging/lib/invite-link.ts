// Doldurma linkindeki token — saf yardımcılar.
//
// Token SAKLANMAZ ama her istendiğinde yeniden üretilebilir: HMAC(anahtar, "davetId.sürüm").
// Böylece hatırlatma SMS'i ilk davetle AYNI linki taşır (eski SMS'teki link ölmez).
// Link açılıp cihaza bağlanınca sürüm (token_ver) artar → eski link geçersiz olur.
// Veritabanında yalnız sha256 özeti durur; anahtar olmadan link üretilemez.
import { createHmac } from 'node:crypto';
import { sha256 } from '../../../common/security/crypto.js';

/** Davetin o anki sürümüne ait token (43 karakter, base64url; doldurma ucu 8–64 bekler). */
export function inviteToken(
  anahtar: Buffer,
  davetId: string,
  surum: number,
): string {
  return createHmac('sha256', anahtar)
    .update(`${davetId}.${surum}`, 'utf8')
    .digest('base64url');
}

/** invitations.token_hash kolonuna yazılan değer. */
export function tokenHash(token: string): Buffer {
  return sha256(token);
}

/** SMS'e konan link. Taban adres doldurma uygulamasının kökü (FILL_URL). */
export function fillLink(tabanUrl: string, token: string): string {
  return `${tabanUrl.replace(/\/+$/, '')}/${token}`;
}
