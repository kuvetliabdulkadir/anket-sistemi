// Aksiyon kuralları (Faz 6 / 6.2, plan K8, G1). Saf; veritabanına dokunmaz.

export const DURUMLAR = [
  'planned',
  'in_progress',
  'blocked',
  'done',
  'cancelled',
] as const;
export type AksiyonDurumu = (typeof DURUMLAR)[number];

export const ONCELIKLER = ['low', 'medium', 'high'] as const;
export type Oncelik = (typeof ONCELIKLER)[number];

/** Kim değiştiriyor: yönetici (action.manage) mi, yalnız sorumlu mu. */
export type Rol = 'manager' | 'owner';

/**
 * Geçiş kuralı:
 *   planlandı / sürüyor / engellendi birbirine ve "tamamlandı"ya geçer;
 *   tamamlandı yalnız "sürüyor"a geri açılır; iptal son durumdur.
 *   İptal yalnız yöneticinin işi (sebep zorunlu, serviste).
 */
export function gecisHatasi(
  eski: AksiyonDurumu,
  yeni: AksiyonDurumu,
  rol: Rol,
): 'same' | 'final' | 'forbidden' | 'invalid' | null {
  if (eski === yeni) return 'same';
  if (eski === 'cancelled') return 'final';
  if (yeni === 'cancelled') return rol === 'manager' ? null : 'forbidden';
  if (eski === 'done') return yeni === 'in_progress' ? null : 'invalid';
  return null;
}

/** Gecikmiş: son tarihi bugünden önce, tamamlanmamış ve iptal edilmemiş. `bugun` YYYY-MM-DD. */
export function gecikmisMi(
  dueOn: string | null,
  durum: AksiyonDurumu,
  bugun: string,
): boolean {
  if (!dueOn || durum === 'done' || durum === 'cancelled') return false;
  return dueOn < bugun;
}

/** Bugün (Europe/Istanbul) YYYY-MM-DD — sunucu saat dilimi ne olursa olsun. */
export function bugunIstanbul(simdi = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(simdi);
}

/** YYYY-MM-DD gerçek bir takvim günü mü (2026-02-30 değil). */
export function gecerliGun(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Düzenlemede değişen alanlar → act.updates.changes ({alan: [önce, sonra]}). */
export function degisiklikler(
  once: Record<string, unknown>,
  sonra: Record<string, unknown>,
): Record<string, [unknown, unknown]> | null {
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of Object.keys(sonra)) {
    const a = once[k] ?? null;
    const b = sonra[k] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = [a, b];
  }
  return Object.keys(out).length ? out : null;
}
