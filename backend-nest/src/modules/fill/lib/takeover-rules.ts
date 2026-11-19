// Devralma (başka cihaza geçiş) kodunun kuralları — saf, birim testli (Faz 3 / 3.10a, plan K16).
//
// Kullanıcı kararı (19 Kasım): davet başına GÜNDE EN ÇOK 1, TOPLAM EN ÇOK 3 kod. Her kod 5 dakika
// geçerli, 5 deneme hakkı; 5 yanlışta kod ölür (yenisi ertesi gün). Kod 6 hane, HMAC ile saklanır.
// SMS metninde link YOK ve "kimseyle paylaşmayın" uyarısı var.
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export const KOD = {
  gunlukEnCok: 1,
  toplamEnCok: 3,
  gecerlilikMs: 5 * 60_000,
  denemeHakki: 5,
} as const;

const GUN_MS = 24 * 60 * 60_000;

/** Yeni kod istenebilir mi? `gonderilen`: bu davete daha önce giden kodların zamanları. */
export function kodHakki(
  gonderilen: readonly Date[],
  simdi: Date,
): { ok: true } | { ok: false; sebep: 'daily' | 'total'; sonraki?: Date } {
  if (gonderilen.length >= KOD.toplamEnCok)
    return { ok: false, sebep: 'total' };
  const sonGun = gonderilen.filter(
    (t) => simdi.getTime() - t.getTime() < GUN_MS,
  );
  if (sonGun.length >= KOD.gunlukEnCok) {
    const enEski = Math.min(...sonGun.map((t) => t.getTime()));
    return { ok: false, sebep: 'daily', sonraki: new Date(enEski + GUN_MS) };
  }
  return { ok: true };
}

/** 6 haneli kod (baştaki sıfırlar korunur). */
export const yeniKod = (): string =>
  String(randomInt(0, 1_000_000)).padStart(6, '0');

/** Saklanan değer: davete bağlı HMAC (başka davetin kodu bu davette geçmez). */
export const kodOzeti = (
  anahtar: Buffer,
  davetId: string,
  kod: string,
): Buffer =>
  createHmac('sha256', anahtar).update(`${davetId}:${kod}`, 'utf8').digest();

export const kodEsit = (a: Buffer, b: Buffer): boolean =>
  a.length === b.length && timingSafeEqual(a, b);

/** SMS metni: link yok, paylaşmama uyarısı. */
export const kodMetni = (kod: string): string =>
  `Anket kodunuz: ${kod}. Bu kodu kimseyle paylaşmayın.`;
