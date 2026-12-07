-- 074_event_field_in_messages.sql — Olay alanı mesajda {değişken} olarak kullanılabilir mi.
-- Varsayılan kapalı: hassas bir alan (tutar, not …) kendiliğinden mesaja sızmasın.
ALTER TABLE dist.event_fields
  ADD COLUMN in_messages boolean NOT NULL DEFAULT false;
