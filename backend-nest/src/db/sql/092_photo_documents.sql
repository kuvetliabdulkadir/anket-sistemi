-- 092_photo_documents.sql — Fotoğraf sorusu belge de kabul edebilir (PDF, Word, Excel, CSV).
-- Belgeler ayrı tabloya değil resp.photos'a yazılır: kurum kapsamı (RLS), kota, 24 saatlik
-- bekleme temizliği ve gönderimde cevaba bağlama aynen geçerli olsun diye.
-- kind = 'document' satırında image = belgenin kendisi, thumb = boş (küçük resim yok).
-- Soruda hangi türlerin kabul edildiği questions.settings.accept'te durur (yoksa yalnız fotoğraf).
ALTER TABLE resp.photos
  ADD COLUMN kind text NOT NULL DEFAULT 'photo' CHECK (kind IN ('photo', 'document')),
  ADD COLUMN name text CHECK (char_length(name) BETWEEN 1 AND 150),
  ADD COLUMN mime text CHECK (mime IN (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv'
  )),
  ADD CONSTRAINT photos_document_meta CHECK ((kind = 'document') = (name IS NOT NULL AND mime IS NOT NULL));
