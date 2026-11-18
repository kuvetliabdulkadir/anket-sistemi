-- 034_survey_drafts.sql — Faz 2 / Adım 2.3: taslak kaydı.
-- Editör "son kayıt" saatini, Anketlerim listesi "son değişiklik"i gösteriyor (SurveyDraft.updatedAt).
-- Taslak her kayıtta draft_rev'i artırıyor; saat de aynı satırda tutulur.
ALTER TABLE survey.versions ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
