-- 019_unit_detail_fields.sql — Faz 1 / Adım 11a: birim kartının eksik alanları.
--
-- Neden: arayüz sözleşmesi (frontend/packages/api/src/units.ts) birim kartında adres,
-- şehir ve iletişim bilgisi, birim türünde de bir ikon bekliyor. Şema bunları
-- taşımıyordu. Karar (2026-11-08, kullanıcı): sözleşme kırpılmaz, şema tamamlanır —
-- böylece tanıtım sürümündeki ekran gerçek API'ye hiç değişmeden bağlanır.

-- 1) Birim kartı alanları. Üçü de isteğe bağlı: bir departmanın adresi olmaz,
--    bir bayinin olur. Boş değer NULL tutulur, API katmanı dışarıya '' olarak verir.
ALTER TABLE org.units
  ADD COLUMN address text,
  ADD COLUMN city    text,
  ADD COLUMN contact text;

COMMENT ON COLUMN org.units.address IS 'birim adresi; serbest metin, isteğe bağlı';
COMMENT ON COLUMN org.units.city    IS 'şehir; raporlarda kırılım olarak kullanılabilir';
COMMENT ON COLUMN org.units.contact IS 'birim sorumlusu / iletişim notu; serbest metin';

-- 2) Tür ikonu. Arayüz ağaçta her türü kendi ikonuyla gösteriyor; liste sabit tutulur,
--    çünkü ikon dosyaları frontend'de (lucide) adla eşleşiyor — uydurma bir ad boş
--    kutu olarak çizilir. Yeni ikon gerekirse bu CHECK ve frontend birlikte güncellenir.
ALTER TABLE org.unit_types
  ADD COLUMN icon text NOT NULL DEFAULT 'folder'
      CHECK (icon IN ('building', 'factory', 'store', 'map', 'folder', 'briefcase'));

-- Hâlihazırdaki bayi türleri dükkân ikonuyla daha anlaşılır; geri kalanı 'folder' kalır.
UPDATE org.unit_types SET icon = 'store' WHERE is_dealer;

COMMENT ON COLUMN org.unit_types.icon IS 'frontend ikon adı (lucide); liste CHECK ile sabit';
