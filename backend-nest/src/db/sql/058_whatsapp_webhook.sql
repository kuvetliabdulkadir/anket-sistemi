-- 058_whatsapp_webhook.sql — 30 Kasım: WhatsApp webhook'u (Meta durum bildirimleri).
--
-- Meta, gönderdiğimiz mesajın sonrasını (iletildi / okundu / gitmedi) ve kişinin yazdığı mesajı
-- /api/webhook/whatsapp adresine bildirir. Durum ve olay tabloları 007'den beri hazır
-- (delivery_state 'read', dist.message_events); burada yalnız hesap tarafı eklenir:
-- 1) Meta uygulama anahtarı (App Secret): gelen isteğin imzası bununla doğrulanır. Şifreli,
--    geri okunmaz; ekranda son 4 hane.
-- 2) Doğrulama kodu: Meta adresi eklerken sorar. Sistem üretir, gizli değildir.
-- 3) Son bildirim anı: Sistem kartında görünür; boşsa Meta bize hiç ulaşamamıştır.

ALTER TABLE dist.channel_accounts
  ADD COLUMN webhook_secret_enc   bytea,
  ADD COLUMN webhook_secret_last4 text CHECK (webhook_secret_last4 IS NULL OR length(webhook_secret_last4) <= 4),
  ADD COLUMN webhook_verify_token text,
  ADD COLUMN last_webhook_at      timestamptz,
  ADD CONSTRAINT channel_accounts_webhook_secret_pair
    CHECK ((webhook_secret_enc IS NULL) = (webhook_secret_last4 IS NULL));

COMMENT ON COLUMN dist.channel_accounts.webhook_secret_enc IS
  'Meta uygulama anahtarı (App Secret), AES-GCM (channel-secret); webhook imzası için, geri okunmaz (058)';
COMMENT ON COLUMN dist.channel_accounts.webhook_secret_last4 IS 'uygulama anahtarının son 4 hanesi (058)';
COMMENT ON COLUMN dist.channel_accounts.webhook_verify_token IS
  'Meta webhook doğrulama kodu; sistem üretir, Meta paneline girilir (058)';
COMMENT ON COLUMN dist.channel_accounts.last_webhook_at IS 'Meta''dan gelen son geçerli bildirim anı (058)';

-- Aynı bildirim Meta'dan birden çok gelebilir: mesaj başına durum bir kez yazılır.
CREATE INDEX IF NOT EXISTS message_events_msg_idx ON dist.message_events (message_id, state);
