-- Eski isteklerde neden bilinmez. Ham satır ve iletişim bilgisi tutulmaz.
ALTER TABLE dist.event_intake_log ADD COLUMN skip_details jsonb;
