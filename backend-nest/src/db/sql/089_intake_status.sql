-- 089_intake_status.sql — Olay kaynağı günlüğünde iki yeni durum:
--   skipped      : isteğin bütün satırları atlandı (ör. hepsi aynı gün tekrar); hata değildir
--   unauthorized : iptal edilmiş ya da süresi dolmuş anahtarla gelen olay isteği (401)
-- Eskiden tümü atlanan istek "rejected" yazılıyordu ve "Hatalı istek" sayısını şişiriyordu.

ALTER TABLE dist.event_intake_log DROP CONSTRAINT event_intake_log_status_check;
ALTER TABLE dist.event_intake_log ADD CONSTRAINT event_intake_log_status_check
  CHECK (status IN ('ok', 'partial', 'rejected', 'bad_signature', 'needs_confirm', 'skipped', 'unauthorized'));

-- Hata kodu olmadan reddedilmiş (tümü atlanmış) eski istekler
UPDATE dist.event_intake_log SET status = 'skipped'
 WHERE status = 'rejected' AND error IS NULL AND skipped_ct > 0 AND accepted_ct = 0;

-- Yetkisiz istek sıklığı denetimi için (anahtar başına son kayıt)
CREATE INDEX event_intake_log_key_idx ON dist.event_intake_log (api_key_id, received_at DESC);
