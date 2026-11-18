-- 032_survey_builder.sql — Faz 2 / Adım 2.1: anket oluşturucunun şema hazırlığı.
-- Kararlar: docs/Faz 2 Planı — Anket Oluşturucu.md, bölüm 2 (K3, K6) ve "bulunan açık".

-- 1) Soru tipleri: arayüz 16 tip çiziyor, enum'da 12 vardı (K3).
--    ADD VALUE işlem içinde çalışır; yeni değer bu göçte kullanılmadığı için sorun yok.
ALTER TYPE survey.question_type ADD VALUE IF NOT EXISTS 'star';
ALTER TYPE survey.question_type ADD VALUE IF NOT EXISTS 'ranking';
ALTER TYPE survey.question_type ADD VALUE IF NOT EXISTS 'repeat_list';
ALTER TYPE survey.question_type ADD VALUE IF NOT EXISTS 'number';

-- 2) Kilit açığı: yayındaki sürümün seçenekleri ve matris satırları değiştirilebiliyordu.
--    Bu tablolarda version_id yok; sürüme soru üzerinden ulaşılır.
--    Taslakta soru silinince seçenekler CASCADE ile silinir; o anda soru satırı bulunamaz
--    (st NULL) ve silme geçer. Yayındaki soru zaten questions_lock ile silinemez.
CREATE FUNCTION survey.lock_published_child() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st survey.version_state;
BEGIN
  SELECT v.state INTO st
    FROM survey.questions q
    JOIN survey.versions v ON v.id = q.version_id
   WHERE q.id = COALESCE(NEW.question_id, OLD.question_id);
  IF st IS NOT NULL AND st <> 'draft' THEN
    RAISE EXCEPTION 'Yayındaki sürümün soruları değiştirilemez; yeni sürüm oluşturun';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER question_options_lock BEFORE INSERT OR UPDATE OR DELETE ON survey.question_options
  FOR EACH ROW EXECUTE FUNCTION survey.lock_published_child();
CREATE TRIGGER matrix_rows_lock BEFORE INSERT OR UPDATE OR DELETE ON survey.matrix_rows
  FOR EACH ROW EXECUTE FUNCTION survey.lock_published_child();

-- 3) Kategori: arayüz renk (hex, CATEGORY_COLORS paletinin ilki varsayılan) ve pasif kategori gösteriyor.
ALTER TABLE survey.categories
  ADD COLUMN color  text    NOT NULL DEFAULT '#d6b092' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN active boolean NOT NULL DEFAULT true;

-- 4) Yumuşak silme (K6): cevabı olan anketin rapor geçmişi kaybolmasın.
ALTER TABLE survey.surveys ADD COLUMN deleted_at timestamptz;
CREATE INDEX surveys_live_idx ON survey.surveys (tenant_id) WHERE deleted_at IS NULL;

-- 5) Kurumsal şablon: kurumun herkese açtığı şablon. "Benim" şablonum = created_by.
--    tenant_id NULL (sistem şablonu) ayrı bir şey; ona dokunulmadı.
ALTER TABLE survey.templates ADD COLUMN is_corporate boolean NOT NULL DEFAULT false;
