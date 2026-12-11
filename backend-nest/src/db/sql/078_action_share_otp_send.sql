-- Gönderim sürerken aynı paylaşım linki için ikinci bir OTP ayrılmasını önler.
ALTER TABLE act.share_links ADD COLUMN otp_send_pending_until timestamptz;
