// Parola özetleme ve doğrulama. Argon2id kullanılır (@node-rs/argon2).
// Özet, algoritma ve parametreleri kendi içinde taşır; ileride parametre değişirse
// eski özetler yine doğrulanır.
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';

// OWASP'ın argon2id için önerdiği alt sınırın üstü; tek sunucuda rahat çalışır.
// algorithm verilmiyor: @node-rs/argon2 varsayılanı zaten Argon2id.
const AYARLAR = {
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
} as const;

/** En az kuralları: panelde yönetici parolası. */
export const PAROLA_EN_AZ_UZUNLUK = 10;

export async function hashPassword(parola: string): Promise<string> {
  return argonHash(parola, AYARLAR);
}

/**
 * Parolayı özetle karşılaştırır. Bozuk/boş özette hata fırlatmaz, false döner —
 * çağıran taraf "yanlış parola" ile aynı yoldan ilerler.
 */
export async function verifyPassword(parola: string, ozet: string | null): Promise<boolean> {
  if (!ozet) return false;
  try {
    return await argonVerify(ozet, parola);
  } catch {
    return false;
  }
}

/** Parola yeterince güçlü mü? Uzunluk + en az bir harf ve bir rakam. */
export function isStrongEnough(parola: string): boolean {
  return (
    parola.length >= PAROLA_EN_AZ_UZUNLUK && /[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(parola) && /[0-9]/.test(parola)
  );
}
