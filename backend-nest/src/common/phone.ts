// Telefon numarası: tek biçime çevirme, maskeleme, ekrana yazma.
//
// Kurallar frontend ile BİREBİR aynı olmalı (frontend/packages/api/src/mock/data/normalize.ts),
// yoksa ekranda geçerli görünen numarayı sunucu reddeder.
//
// Veritabanında üç alan var ve üçü de buradan doldurulur:
//   phone_enc   — AES ile şifreli tam numara (crypto.ts)
//   phone_bidx  — HMAC kör indeks; tekrar kontrolü ve arama bunun üzerinden yapılır (keys.ts)
//   phone_last4 — son 4 hane, maskeli gösterim için (listede şifre çözmeye gerek kalmasın)

/**
 * "0532 123 45 67", "5321234567", "+90 532…" → "+905321234567".
 * Yalnız Türkiye cep numarası (5xx) kabul edilir; geçersizse null.
 */
export function normPhone(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('90') && d.length === 12) d = d.slice(2);
  if (d.startsWith('0') && d.length === 11) d = d.slice(1);
  return /^5\d{9}$/.test(d) ? `+90${d}` : null;
}

/** Listede ve geçmiş kayıtlarında görünen hâli: "•••• 4567". */
export const maskPhone = (p: string | null): string | null => (p ? `•••• ${p.slice(-4)}` : null);

/** phone_last4 kolonuna yazılan değer. */
export const phoneLast4 = (p: string): string => p.slice(-4);

/**
 * Açık gösterim ("Telefonu göster" izniyle): "+905321234567" → "0532 123 45 67".
 * Her çağrı denetim günlüğüne yazılır; bu işlev yalnız biçimlendirir.
 */
export const formatPhone = (p: string): string =>
  `0${p.slice(3, 6)} ${p.slice(6, 9)} ${p.slice(9, 11)} ${p.slice(11)}`;
