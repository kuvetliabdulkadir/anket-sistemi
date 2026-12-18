-- 091_photo_count_limit.sql — Soru başına fotoğraf sınırı artık Ayarlar → Genel'den (1–10).
-- 079'daki 1–3 kısıtı 10'a çıkarılır; aksi hâlde 3'ten fazla fotoğraflı cevap kaydedilemez.
-- Kesin tavan kodda: settings/photo-policy.ts FOTO_SORU_TAVANI.
ALTER TABLE resp.answers DROP CONSTRAINT IF EXISTS answers_photo_count_check;
ALTER TABLE resp.answers ADD CONSTRAINT answers_photo_count_check CHECK (photo_count BETWEEN 1 AND 10);
