-- 024_import_layouts.sql — Faz 1 / Adım 14: içe aktarmanın iki eksik parçası.
--
-- 1. people.import_layouts — kaydedilmiş kolon eşlemesi ("dosya düzeni").
--    Sözleşmede var (frontend/packages/api/src/imports.ts → ImportLayout), şemada yoktu.
-- 2. import_batches'a dosya adı ve içerik parmak izi.
--
-- Karar (2026-11-13): yüklenen Excel dosyası sunucuda SAKLANMAZ, yalnız adı ve sha256'sı
-- tutulur. Sebep: dosyanın içinde telefonlar düz metin duruyor; diske koymak telefonu
-- şifreli tutma kuralını delerdi. "Bu dosya daha önce yüklenmişti" uyarısı (sözleşmedeki
-- previousUpload) parmak iziyle çalışır, dosyanın kendisine gerek yok.

-- ---------------------------------------------------------------------
-- 1. Kaydedilmiş dosya düzeni
-- ---------------------------------------------------------------------
-- Kullanıcı kolonları bir kez eşler ve kaydeder; aynı başlıklı dosya tekrar
-- yüklendiğinde eşleme kendiliğinden uygulanır.
--
-- Karar (2026-11-13): düzen kuruma aittir, people.import izni olan her yönetici görür
-- ve kullanır (aynı İK dosyasını yerine bakan kişi de yükleyebilsin). Listede kimin
-- kaydettiği ve tarihi yazsın diye created_by + created_at tutulur.
-- Düzen yalnız "kolon eşleme tarifi"dir, içinde kişi verisi yok; bu yüzden birim
-- kapsamına bağlanmaz.
CREATE TABLE people.import_layouts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  name        text NOT NULL,
  headers     jsonb NOT NULL,                 -- dosyanın başlık satırı (eşleşme bununla bulunur)
  column_map  jsonb NOT NULL,                 -- dosya başlığı -> sistem alanı
  value_map   jsonb NOT NULL DEFAULT '{}',    -- alan -> dosyadaki değer -> sistem değeri (birim, tür)
  created_by  bigint NOT NULL REFERENCES iam.users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Aynı ad iki kez kaydedilmesin; kullanıcı var olan düzeni günceller.
CREATE UNIQUE INDEX import_layouts_name_uq ON people.import_layouts (tenant_id, name);

COMMENT ON TABLE people.import_layouts IS
  'kaydedilmiş kolon eşlemesi; aynı başlıklı dosyada kendiliğinden uygulanır';
COMMENT ON COLUMN people.import_layouts.headers IS
  'dosyanın başlık satırı, dizi olarak; gelen dosyayla eşleşme bu listeye bakılarak bulunur';
-- Ad notu: sözleşmedeki alanlar columns / values, kolon adları column_map / value_map.
-- Sebep: VALUES PostgreSQL'de ayrılmış sözcük, kolon adı olamaz. Adlar import_batches
-- .column_map ile de böylece aynı desende duruyor; çeviri API katmanında yapılır.
COMMENT ON COLUMN people.import_layouts.value_map IS
  'birim ve tür gibi alanlarda dosyadaki yazılışın sistemdeki karşılığı; birim KİMLİĞİ tutulur, adı değil';

-- ---------------------------------------------------------------------
-- 2. Dosya adı ve parmak izi
-- ---------------------------------------------------------------------
-- Geçmiş listesi dosya adını gösteriyor (ImportHistoryRow.fileName), "aynı dosya daha
-- önce yüklendi" uyarısı da parmak izine bakıyor. Dosyasız (entegrasyon) çalışmada
-- ikisi de boş kalır.
ALTER TABLE people.import_batches
  ADD COLUMN file_name    text,
  ADD COLUMN content_hash bytea;

COMMENT ON COLUMN people.import_batches.file_name IS
  'yüklenen dosyanın adı; entegrasyon çalışmasında NULL';
COMMENT ON COLUMN people.import_batches.content_hash IS
  'dosya içeriğinin sha256''sı; "bu dosya daha önce yüklendi" uyarısı bununla verilir';

-- Aynı içeriği arayan sorgu için.
CREATE INDEX import_batches_hash_idx ON people.import_batches (tenant_id, content_hash)
  WHERE content_hash IS NOT NULL;

-- ---------------------------------------------------------------------
-- 3. Excel'de dosya kaydı zorunluluğu kalkıyor
-- ---------------------------------------------------------------------
-- 023'teki kısıt "source = 'excel' ise file_id dolu olacak" diyordu. Dosyanın kendisini
-- saklamadığımıza göre sys.files kaydı da oluşmuyor. Yerine gelen kural: Excel'de
-- dosyanın ADI zorunlu, entegrasyonda olmaz.
ALTER TABLE people.import_batches
  DROP CONSTRAINT import_batches_file_ck,
  ADD CONSTRAINT import_batches_file_ck
    CHECK ((source = 'excel') = (file_name IS NOT NULL));

COMMENT ON COLUMN people.import_batches.file_id IS
  'dosya saklanmıyor; kolon ileride SFTP gibi dosyayı tutmak gereken bir kaynak için duruyor';
