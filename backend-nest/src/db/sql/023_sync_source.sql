-- 023_sync_source.sql — Faz 1 / Adım 14: dışarıdan veri çekmeye hazırlık.
--
-- Karar (2026-11-12): kişi ve birim listesi dışarıdan (ERP/CRM) gelecek şekilde kurulur.
-- Excel yükleme, bu akışın yalnız bir girişidir; aynı çekirdeği kullanır:
--   kaynak -> eşle -> doğrula -> fark planı -> uygula
--
-- Eşleştirme anahtarı KAYNAK SİSTEMİN kodudur, biz kod uydurmayız:
--   kişi  -> people.persons.external_ref  (sicil no / cari kod; 005'te tekil indeksi var)
--   birim -> org.units.code               (birim kodu; 003'te (tenant_id, code) tekil)
-- Böylece aynı kayıt ikinci kez gelince üstüne yazılır, kopya açılmaz.
--
-- Bu göç üç iş yapar:
--   1. org.units.source  — birimin de kaynağı tutulur (kişide 021'de vardı, birimde yoktu)
--   2. people.import_batches genişler — dosyasız (entegrasyon) çalışmayı da tutabilsin
--   3. batch'e pasife alma sayacı — "listede olmayan kayıt" raporu için

-- ---------------------------------------------------------------------
-- 1. Birimin kaynağı
-- ---------------------------------------------------------------------
-- Kişideki kuralın aynısı: entegrasyondan gelen birimin adı ve kodu panelden
-- değiştirilemez, kaynağında düzeltilir. Yoksa bir sonraki senkron üstüne yazar
-- ve kullanıcı değişikliğinin neden kaybolduğunu anlamaz.
CREATE TYPE org.unit_source AS ENUM ('manual','excel','integration');

ALTER TABLE org.units
  ADD COLUMN source org.unit_source NOT NULL DEFAULT 'manual';

COMMENT ON COLUMN org.units.source IS
  'birimin kaynağı; integration = ad ve kod panelden düzenlenemez';

COMMENT ON COLUMN org.units.code IS
  'birim kodu; dış sistemden geliyorsa KAYNAK SİSTEMİN kodu (eşleştirme anahtarı)';

-- ---------------------------------------------------------------------
-- 2. Aktarım partisi artık dosyaya bağlı değil
-- ---------------------------------------------------------------------
-- 005'te tablo yalnız Excel düşünülerek kurulmuştu: file_id ve created_by zorunluydu.
-- Zamanlanmış entegrasyon çalışmasında ikisi de yok (dosya yok, başlatan kullanıcı yok).
ALTER TABLE people.import_batches
  ALTER COLUMN file_id DROP NOT NULL,
  ALTER COLUMN created_by DROP NOT NULL;

-- Kaynağı ve neyi aktardığı. entity sayesinde aynı tablo birim aktarımını da tutar;
-- tablo adı people.import_batches kalıyor (ad değişikliği kod genelinde dalga yaratır).
ALTER TABLE people.import_batches
  ADD COLUMN source  text NOT NULL DEFAULT 'excel',   -- excel / pull / push / sftp
  ADD COLUMN entity  text NOT NULL DEFAULT 'people',  -- people / units
  ADD COLUMN deactivated_ct int NOT NULL DEFAULT 0,   -- listede olmayıp pasife alınan
  ADD COLUMN skipped_ct     int NOT NULL DEFAULT 0;   -- değişmediği için dokunulmayan

ALTER TABLE people.import_batches
  ADD CONSTRAINT import_batches_source_ck CHECK (source IN ('excel','pull','push','sftp')),
  ADD CONSTRAINT import_batches_entity_ck CHECK (entity IN ('people','units')),
  -- Excel'de dosya zorunlu kalsın; entegrasyonda dosya olmaz.
  ADD CONSTRAINT import_batches_file_ck
    CHECK ((source = 'excel') = (file_id IS NOT NULL));

COMMENT ON TABLE people.import_batches IS
  'bir aktarım çalışması (Excel ya da entegrasyon); entity kolonu kişi/birim ayrımını tutar';
COMMENT ON COLUMN people.import_batches.created_by IS
  'başlatan kullanıcı; zamanlanmış entegrasyon çalışmasında NULL (= sistem)';
COMMENT ON COLUMN people.import_batches.state IS
  'validating -> ready (ön kontrol bitti, onay bekliyor) -> applied | failed';

-- ---------------------------------------------------------------------
-- 3. Satır sonucuna "pasife alındı" eklenir
-- ---------------------------------------------------------------------
-- import_rows.outcome bugün add/update/skip/error tutuyor. Tam senkronda dördüncü bir
-- sonuç var: gelen listede olmayan kayıt pasife alınır (SİLİNMEZ; geçmişi ve eski
-- cevapları raporlarda durmaya devam eder).
COMMENT ON COLUMN people.import_rows.outcome IS
  'add / update / skip / deactivate / error — deactivate: gelen listede yok, pasife alındı';
