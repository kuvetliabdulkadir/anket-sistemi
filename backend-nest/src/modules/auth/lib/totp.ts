// TOTP (zaman temelli tek kullanımlık kod) ve kurtarma kodları — saf yardımcılar.
// Veritabanı ve HTTP yok: burada yalnız üretme/doğrulama kuralları var.
//
// Kullanıcı tarafı: Google Authenticator, Microsoft Authenticator vb. QR kodu okur.
// Sunucuda secret şifreli saklanır (common/security/crypto.ts), düz metin yalnız kurulum
// sırasında bir kez ekrana gelir.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';

/** QR'da ve uygulamada görünen ad: Ayarlar'daki şirket adı; boşsa bu. */
export const ISSUER = 'Anket Sistemi';

/** Kaç kurtarma kodu üretilir (plan: 8). */
export const KURTARMA_KODU_SAYISI = 8;

/**
 * Kodun kabul edildiği zaman payı (saniye).
 * Telefon saati birkaç saniye kaymış olabilir; 30 saniye bir adım geri/ileri demek.
 * Daha geniş pencere kodun ömrünü gereksiz uzatır.
 */
const ZAMAN_PAYI_SN = 30;

export interface TotpKurulum {
  /** Base32 secret — şifrelenip saklanır. */
  secret: string;
  /** otpauth:// adresi; QR bundan üretilir. */
  uri: string;
}

/** Yeni bir TOTP kurulumu üretir. issuer: doğrulama uygulamasında görünen kurum adı. */
export function createTotpSetup(email: string, issuer = ISSUER): TotpKurulum {
  const secret = generateSecret();
  return {
    secret,
    uri: generateURI({ issuer: issuer.trim() || ISSUER, label: email, secret }),
  };
}

/** Doğrulama sonucu. Geçerliyse zaman adımı her zaman dolu olur. */
export type TotpSonuc = { valid: false } | { valid: true; timeStep: number };

/** TOTP adım uzunluğu (saniye) — RFC 6238 varsayılanı, otplib de bunu kullanıyor. */
const ADIM_SN = 30;

/**
 * Kodu doğrular.
 * @param lastStep Daha önce kabul edilmiş en son zaman adımı. Aynı veya daha eski adıma
 *                 ait kod reddedilir — biri kodu omzunuzdan okuyup 20 saniye içinde
 *                 kullanmaya çalışırsa işe yaramaz.
 */
export function verifyTotp(secret: string, kod: string, lastStep: number | null): TotpSonuc {
  // Boşluklu girilen kodlar ("123 456") kabul edilsin.
  const temiz = kod.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(temiz)) return { valid: false };

  const sonuc = verifySync({
    secret,
    token: temiz,
    epochTolerance: ZAMAN_PAYI_SN,
    ...(lastStep != null ? { afterTimeStep: lastStep } : {}),
  });

  if (!sonuc.valid) return { valid: false };

  // timeStep otplib'in TOTP sonucunda dolu gelir; birleşim tipi yüzünden daraltılıyor.
  // Gelmezse şimdiki zamandan hesaplanır (tekrar koruması yine çalışır).
  const timeStep =
    'timeStep' in sonuc && typeof sonuc.timeStep === 'number'
      ? sonuc.timeStep
      : Math.floor(Date.now() / 1000 / ADIM_SN);

  return { valid: true, timeStep };
}

/**
 * Kurtarma kodu: okunabilir olsun diye 4'erli üç küme (ör. "7h2k-9fqd-m3xa", ~59 bit).
 * 8 Aralık'tan önce üretilen kodlar 4'erli iki kümeydi; onlar da kabul edilir (O9).
 */
export function createRecoveryCodes(adet = KURTARMA_KODU_SAYISI): string[] {
  // Karışan harfler (l/1, o/0) alfabeden çıkarıldı.
  const alfabe = 'abcdefghjkmnpqrstuvwxyz23456789';
  const kodlar: string[] = [];
  for (let i = 0; i < adet; i++) {
    const harfler = [...randomBytes(12)].map((b) => alfabe[b % alfabe.length]).join('');
    kodlar.push(normalizeRecoveryCode(harfler));
  }
  return kodlar;
}

/**
 * Kurtarma kodunun saklanan özeti: ana anahtardan türetilen anahtarla HMAC (güvenlik O9).
 * Kod kendisi veritabanına yazılmaz; veritabanı tek başına sızarsa özet denenerek çözülemez.
 */
export function hashRecoveryCode(kod: string, anahtar: Buffer): Buffer {
  return createHmac('sha256', anahtar).update(normalizeRecoveryCode(kod), 'utf8').digest();
}

/** 8 Aralık öncesi kodların anahtarsız özeti; yalnız eski kayıtları tanımak için. */
function eskiOzet(kod: string): Buffer {
  return createHash('sha256').update(normalizeRecoveryCode(kod), 'utf8').digest();
}

/** Kullanıcı büyük harfle veya tiresiz yazabilir; karşılaştırma öncesi tek biçime getirilir. */
export function normalizeRecoveryCode(kod: string): string {
  const sade = kod.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (sade.length !== 8 && sade.length !== 12) return sade;
  return sade.match(/.{4}/g)!.join('-');
}

/**
 * Özet karşılaştırması: zamanlama sızdırmasın. Eski (anahtarsız) özetli kodlar da kabul
 * edilir; kullanıcı kodlarını yenileyince hepsi anahtarlı olur.
 */
export function recoveryCodeMatches(kod: string, saklananOzet: Buffer, anahtar: Buffer): boolean {
  const esit = (ozet: Buffer) =>
    ozet.length === saklananOzet.length && timingSafeEqual(ozet, saklananOzet);
  return esit(hashRecoveryCode(kod, anahtar)) || esit(eskiOzet(kod));
}
