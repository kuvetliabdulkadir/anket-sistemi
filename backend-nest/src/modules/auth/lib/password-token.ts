// Davet ve parola sıfırlama bağlantılarının üretimi — saf yardımcılar.
//
// Bağlantıdaki değer veritabanında SAKLANMAZ, yalnız sha256 özeti tutulur. Böylece
// veritabanını okuyan biri (yedek dosyası, sızıntı) kimsenin hesabını ele geçiremez.
import { randomBytes } from 'node:crypto';
import { sha256 } from '../../../common/security/crypto.js';

/** Bağlantının geçerlilik süresi: 24 saat (kullanıcı kararı, 2026-11-06). */
export const TOKEN_OMRU_MS = 24 * 60 * 60 * 1000;

/** Bağlantının amacı. */
export type TokenAmaci = 'invite' | 'reset';

/** Üretilen bağlantı: düz değer bir kez döner, veritabanına özeti yazılır. */
export interface UretilenToken {
  /** Bağlantıda giden değer. Yalnız bu üretimde elimizde olur. */
  token: string;
  hash: Buffer;
  expiresAt: Date;
}

export function createPasswordToken(simdi = new Date()): UretilenToken {
  // 32 bayt rastgele: tahmin edilemez. base64url çünkü adres satırında kaçış gerektirmez.
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    hash: hashToken(token),
    expiresAt: new Date(simdi.getTime() + TOKEN_OMRU_MS),
  };
}

export function hashToken(token: string): Buffer {
  return sha256(token);
}

/**
 * Kullanıcıya gidecek bağlantı.
 * Davet ve sıfırlama aynı sayfayı açar; sayfa amaca göre başlığını değiştirir.
 */
export function buildPasswordLink(panelUrl: string, amac: TokenAmaci, token: string): string {
  const taban = panelUrl.replace(/\/+$/, '');
  return `${taban}/parola/${amac === 'invite' ? 'davet' : 'sifirla'}/${token}`;
}
