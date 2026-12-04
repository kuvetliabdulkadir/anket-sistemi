// Panel izin kataloğu. Kaynak sözleşme: frontend/packages/api/src/mock/data/managers.ts (CATALOG)
// ve panel.ts → Permission tipi. Liste kodda sabit durur; seed:permissions komutu bunu
// iam.permissions tablosuna yazar, GET /api/permissions/catalog da buradan döner.
//
// `sensitive` (şemada iam.permissions.is_sensitive) iki şeyi tetikler:
//   1. İzni olan kullanıcı TOTP kurmak zorundadır (permission.guard → TOTP_REQUIRED).
//   2. İzni kullanan uçlarda step-up doğrulaması istenir (Adım 9).

/** Katalog grupları — frontend'deki PermGroup tipiyle aynı. */
export type PermGroup = 'survey' | 'dispatch' | 'report' | 'action' | 'directory' | 'org' | 'settings';

export interface PermissionDef {
  code: string;
  group: PermGroup;
  sensitive: boolean;
  /** Panelde gösterilmez (frontend kendi metnini kullanır); tohumlama ve okunurluk için. */
  note: string;
}

export const PERMISSION_CATALOG: readonly PermissionDef[] = [
  // --- Anket ---
  { code: 'survey.create', group: 'survey', sensitive: false, note: 'Anket oluşturur ve düzenler' },
  { code: 'template.save', group: 'survey', sensitive: false, note: 'Şablon kaydeder' },
  { code: 'survey.import', group: 'survey', sensitive: false, note: 'Anket içe aktarır' },

  // --- Gönderim ---
  { code: 'dispatch.send', group: 'dispatch', sensitive: false, note: 'Anket gönderir' },
  { code: 'automation.manage', group: 'dispatch', sensitive: false, note: 'Otomatik gönderim kurar' },
  { code: 'customer.followup', group: 'dispatch', sensitive: true, note: 'Müşteri takip araması yapar (kişi bilgisi görür)' },
  { code: 'channel.sms', group: 'dispatch', sensitive: false, note: 'SMS kanalını kullanır' },
  { code: 'channel.whatsapp', group: 'dispatch', sensitive: false, note: 'WhatsApp kanalını kullanır' },
  { code: 'channel.email', group: 'dispatch', sensitive: false, note: 'E-posta kanalını kullanır (anket daveti)' },
  { code: 'dispatch.named', group: 'dispatch', sensitive: true, note: 'İsimli anket gönderir' },

  // --- Rapor ---
  { code: 'report.view', group: 'report', sensitive: false, note: 'Raporları görür' },
  // Plan kararı (2026-11-05): dışa aktarma hassas sayılır, step-up doğrulaması ister.
  // Not: frontend mock'unda sensitive: false yazıyor; mock güncellenecek.
  { code: 'report.export', group: 'report', sensitive: true, note: 'Rapor dışa aktarır' },
  { code: 'report.rawComments', group: 'report', sensitive: true, note: 'Ham (maskesiz) yorumları görür' },
  // Faz 5 için şimdiden tanımlanan izinler (uçları sonra gelecek).
  { code: 'report.respondentList', group: 'report', sensitive: true, note: 'Kişi bazlı döküm: bu kişi hangi ankete ne cevap verdi' },
  { code: 'report.questionRespondents', group: 'report', sensitive: true, note: 'Soru bazlı döküm: bu cevabı kimler verdi' },
  { code: 'report.revealIdentity', group: 'report', sensitive: true, note: 'Anonim ankette token → kişi çözer' },

  // --- Aksiyon (Faz 6, plan K1) ---
  // view: kapsamındakini görür, kendine verileni günceller · manage: açar, atar, düzenler, iptal eder
  { code: 'action.view', group: 'action', sensitive: false, note: 'Aksiyonları görür' },
  { code: 'action.manage', group: 'action', sensitive: false, note: 'Aksiyon açar ve yönetir' },

  // --- Rehber ---
  { code: 'people.manage', group: 'directory', sensitive: false, note: 'Kişileri yönetir' },
  { code: 'people.import', group: 'directory', sensitive: false, note: 'Excel ile kişi aktarır' },
  { code: 'people.revealPhone', group: 'directory', sensitive: true, note: 'Telefon numarasını açar' },
  { code: 'groups.manage', group: 'directory', sensitive: false, note: 'Grupları yönetir' },

  // --- Kurum ---
  { code: 'units.manage', group: 'org', sensitive: false, note: 'Birim ağacını yönetir' },
  { code: 'units.import', group: 'org', sensitive: false, note: 'Dosyadan birim ağacı aktarır' },

  // --- Ayarlar ---
  { code: 'messageTemplates.manage', group: 'settings', sensitive: false, note: 'Mesaj şablonlarını yönetir' },
  { code: 'pageInfo.view', group: 'settings', sensitive: false, note: 'Sayfaların ne işe yaradığını gösteren bilgi panelini görür' },
] as const;

/** Tüm izin kodları (süper adminin izni budur). */
export const PERMISSION_CODES: readonly string[] = PERMISSION_CATALOG.map((p) => p.code);

/** Hassas izin kodları — TOTP ve step-up bunlara bakar. */
export const SENSITIVE_CODES: ReadonlySet<string> = new Set(
  PERMISSION_CATALOG.filter((p) => p.sensitive).map((p) => p.code),
);

export function isSensitive(code: string): boolean {
  return SENSITIVE_CODES.has(code);
}

/** Grup sırası: katalog ekranında bu sırayla gösterilir. */
const GRUP_SIRASI: readonly PermGroup[] = ['survey', 'dispatch', 'report', 'action', 'directory', 'org', 'settings'];

/** GET /api/permissions/catalog yanıtı (sözleşme: PermissionCatalog). */
export function catalogResponse(): {
  groups: { id: PermGroup; perms: { code: string; sensitive: boolean }[] }[];
} {
  return {
    groups: GRUP_SIRASI.map((id) => ({
      id,
      perms: PERMISSION_CATALOG.filter((p) => p.group === id).map((p) => ({
        code: p.code,
        sensitive: p.sensitive,
      })),
    })),
  };
}
