// İşlem günlüğü uçlarının tipleri ve eylem kodu → kategori eşlemesi.
// Karşılığı frontend/packages/api/src/audit.ts
//
// Günlük DEĞİŞTİRİLEMEZ (audit.log, hash zincirli): yalnız okuma ve dışa aktarma var.
// Kayıtta anket cevabı ve kişisel veri bulunmaz; telefon maskeli yazılır.

import { AUDIT_CATEGORIES } from './lib/audit-log.categories.js';

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

/**
 * Eylem kodunun kategorisi. Kodlar iki üslupta yazılmış (auth.login, groupChanged):
 * ikisini de burada tanıyoruz ki ekran süzgeci tek bir listeye bakabilsin.
 *
 * Eşleşme bulunamayan kod KATEGORI_VARSAYILAN'a düşer; böylece yeni bir eylem kodu
 * eklendiğinde kayıt listede görünmeye devam eder (süzgeçte kaybolmaz).
 */
const KATEGORI_KURALLARI: { onek: string; kategori: AuditCategory }[] = [
  // Kimlik
  { onek: 'auth.', kategori: 'login' },
  { onek: 'user.invited', kategori: 'permission' },
  { onek: 'user.reinvited', kategori: 'permission' },
  // Hassas: telefonun açık hâli ve kimlik çözme
  { onek: 'phoneRevealed', kategori: 'sensitive' },
  { onek: 'report.revealIdentity', kategori: 'sensitive' },
  // Faz 4: ham yorum ve kişi bazlı döküm (dışa aktarılanlar da burada, export'ta değil)
  { onek: 'report.raw', kategori: 'sensitive' },
  { onek: 'report.respondent', kategori: 'sensitive' },
  { onek: 'report.questionRespondents', kategori: 'sensitive' },
  // Faz 4 / 4.11: müşteri takip listesi (ad, maskeli telefon, puan)
  { onek: 'followUp.', kategori: 'sensitive' },
  // Rapor erişim listesi (göç 075): kimin raporu göreceği bir yetki değişikliğidir (tam eylem adı: report.accessDenied ile çakışmasın)
  { onek: 'report.accessChanged', kategori: 'permission' },
  // Özel erişimli rapora listede olmayanın denemesi: güvenlik açısından hassas olaylarla birlikte
  { onek: 'report.accessDenied', kategori: 'sensitive' },
  // Dışa aktarma
  { onek: 'peopleExported', kategori: 'export' },
  { onek: 'export.', kategori: 'export' },
  { onek: 'audit.export', kategori: 'export' },
  { onek: 'report.export', kategori: 'export' },
  // Rapor görüntüleme
  { onek: 'report.view', kategori: 'reportView' },
  // Anket ve gönderim (Faz 2–3'te dolacak)
  { onek: 'survey.', kategori: 'survey' },
  { onek: 'template.', kategori: 'survey' },
  { onek: 'wave.', kategori: 'dispatch' },
  { onek: 'fill.', kategori: 'dispatch' },
  { onek: 'dispatch.', kategori: 'dispatch' },
  { onek: 'automation.', kategori: 'dispatch' },
  { onek: 'recurrence.', kategori: 'dispatch' },
  // Faz 6: aksiyonlar anket sonucunun devamı sayılır
  { onek: 'action.', kategori: 'survey' },
  { onek: 'event.', kategori: 'dispatch' },
  // Rehber
  { onek: 'person.', kategori: 'people' },
  { onek: 'retention.', kategori: 'people' },
  { onek: 'people.', kategori: 'people' },
  { onek: 'group', kategori: 'people' },
  { onek: 'unit', kategori: 'people' },
  // Yetki
  { onek: 'manager.', kategori: 'permission' },
  { onek: 'rolePackage.', kategori: 'permission' },
  { onek: 'role.', kategori: 'permission' },
  { onek: 'permission.', kategori: 'permission' },
  // Ayarlar
  { onek: 'setting', kategori: 'setting' },
  { onek: 'channel.', kategori: 'setting' },
  { onek: 'messageTemplate', kategori: 'setting' },
  { onek: 'surveyCategory.', kategori: 'setting' },
  { onek: 'reportTag.', kategori: 'setting' },
  { onek: 'portal.', kategori: 'setting' },
];

/** Eşleşme bulunamayan kod: ekranda gizlenmesin diye bir gruba konur. */
const KATEGORI_VARSAYILAN: AuditCategory = 'setting';

export function kategoriOf(action: string): AuditCategory {
  // En uzun önek kazanır: 'report.export' ile 'report.view' karışmasın.
  const bulunan = [...KATEGORI_KURALLARI]
    .sort((a, b) => b.onek.length - a.onek.length)
    .find((k) => action.startsWith(k.onek));
  return bulunan?.kategori ?? KATEGORI_VARSAYILAN;
}

/** Bir kategoriye ait eylem kodu önekleri (süzgeç SQL'i bunu kullanır). */
export function onekleriOf(kategori: AuditCategory): string[] {
  return KATEGORI_KURALLARI.filter((k) => k.kategori === kategori).map(
    (k) => k.onek,
  );
}

export interface AuditRow {
  id: string;
  at: string;
  userId: string;
  userName: string;
  category: AuditCategory;
  action: string;
  target: string;
  result: 'ok' | 'denied';
  /** Yalnız süper admine gönderilir. */
  ip?: string;
  device?: string;
  /** Ayrıntıda gösterilecek bilgi var mı (meta dolu mu). */
  hasDiff: boolean;
}

export interface AuditDetail extends AuditRow {
  diff?: { field: string; before: string; after: string }[];
  meta?: Record<string, string>;
}

export interface AuditList {
  items: AuditRow[];
  total: number;
  pageSize: number;
  /** Sonuç sınırı aşıldı: yalnız ilk `limit` kayıt sayılır ve gösterilir. */
  truncated: boolean;
  limit: number;
  /** Saklama kuralına göre en eski tutulan gün. */
  keptSince: string | null;
  showIp: boolean;
  users: { id: string; name: string }[];
}
