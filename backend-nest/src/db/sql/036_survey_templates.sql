-- 036_survey_templates.sql — Faz 2 / Adım 2.9: şablonlar.
-- Şablon bilgisi (ad, açıklama, kategori) sonradan değiştirilebiliyor; liste son değişikliğe göre sıralanır.
-- Açıklama için yeni sütun yok: mevcut `purpose` kullanılır (API'de `description`).
-- Kurumsal şablon: is_corporate = true (032). Kişisel şablonun sahibi created_by.
ALTER TABLE survey.templates ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

-- Liste sorgusu: kurumdaki kurumsal şablonlar + kişinin kendi şablonları
CREATE INDEX templates_tenant_owner_idx ON survey.templates (tenant_id, is_corporate, created_by);
