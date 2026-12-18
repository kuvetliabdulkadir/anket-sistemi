-- 093_photo_doc_count_limit.sql — Fotoğraf ve belge sınırı artık ayrı (her biri 1–10):
-- bir cevapta en çok 10 fotoğraf + 10 belge olabilir.
ALTER TABLE resp.answers DROP CONSTRAINT IF EXISTS answers_photo_count_check;
ALTER TABLE resp.answers ADD CONSTRAINT answers_photo_count_check CHECK (photo_count BETWEEN 1 AND 20);
