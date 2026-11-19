// Kategori listesi ayrı dosyada: DTO bunu import ediyor, tipler dosyası ise servis
// tarafını taşıyor. Aynı dosyadan import etmek döngü yaratıyordu.
export const AUDIT_CATEGORIES = [
  'login',
  'survey',
  'dispatch',
  'reportView',
  'export',
  'people',
  'permission',
  'setting',
  'sensitive',
] as const;
