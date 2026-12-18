import { sql, type Kysely } from 'kysely';
import type { DB } from '../../db/types.generated.js';

const BYTES_PER_GB = 1024 * 1024 * 1024;

/** Soru başına fotoğraf / belge tavanı: kurum ayarı (Ayarlar → Genel) 1..tavan arası, ayar yoksa tavanın kendisi. */
export const FOTO_SORU_TAVANI = 10;
export const FOTO_SORU_VARSAYILAN = FOTO_SORU_TAVANI;
/** Soruda sayı seçilmemişse: fotoğraf (maxItems) ve belge (maxDocs) için ayrı ayrı */
export const SORU_DOSYA_VARSAYILAN = 3;
export const FOTO_SORU_ANAHTARI = 'photo.max_per_question';

/** Fotoğraf sorusunun kabul ettiği türler (questions.settings.accept). Belge = PDF, Word, Excel, CSV. */
export const KABUL_TURLERI = ['photo', 'document'] as const;
export type KabulTuru = (typeof KABUL_TURLERI)[number];

/** Ayardaki listeyi çözer; yoksa/bozuksa yalnız fotoğraf (eski anketler değişmesin). */
export function kabulTurleri(value: unknown): Set<KabulTuru> {
  const liste = Array.isArray(value) ? value.filter((x): x is KabulTuru => (KABUL_TURLERI as readonly unknown[]).includes(x)) : [];
  return new Set(liste.length ? liste : ['photo']);
}

/** Sorunun tür başına sınırı: kabul edilmeyen tür 0; maxItems fotoğraf, maxDocs belge sayısıdır. */
export function dosyaSinirlari(q: { accept?: unknown; maxItems?: unknown; maxDocs?: unknown }): Record<KabulTuru, number> {
  const tur = kabulTurleri(q.accept);
  const sayi = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 ? Math.min(FOTO_SORU_TAVANI, v as number) : SORU_DOSYA_VARSAYILAN);
  return { photo: tur.has('photo') ? sayi(q.maxItems) : 0, document: tur.has('document') ? sayi(q.maxDocs) : 0 };
}

/** Kayıtlı ayar değerini geçerli sınıra çevirir (yoksa/bozuksa varsayılan). */
export function fotoSoruSiniri(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= FOTO_SORU_TAVANI ? n : FOTO_SORU_VARSAYILAN;
}

/** PHOTO_SINIR_GB tanımlı ve > 0 ise bayt sınırı döner; boş veya geçersizse sınırsız (null). */
export function photoLimitBytes(): number | null {
  const raw = process.env.PHOTO_SINIR_GB?.trim();
  if (!raw) return null;
  const gb = Number(raw);
  if (!Number.isFinite(gb) || gb <= 0) return null;
  return Math.floor(gb * BYTES_PER_GB);
}

export async function lockPhotoPolicy(trx: Kysely<DB>, tenant: string) {
  await sql`SELECT pg_advisory_xact_lock(hashtextextended('photos:' || ${tenant}::text, 0))`.execute(trx);
}

export async function photoUsedBytes(db: Kysely<DB>, tenant: string): Promise<number> {
  const { rows } = await sql<{ usedBytes: number }>`
    SELECT COALESCE(sum(octet_length(p.image)+octet_length(p.thumb)),0)::float8 AS "usedBytes"
    FROM resp.photos p
    JOIN survey.questions q ON q.id=p.question_id
    JOIN survey.versions v ON v.id=q.version_id
    JOIN survey.surveys s ON s.id=v.survey_id
    WHERE s.tenant_id=${tenant}
  `.execute(db);
  return rows[0]?.usedBytes ?? 0;
}
