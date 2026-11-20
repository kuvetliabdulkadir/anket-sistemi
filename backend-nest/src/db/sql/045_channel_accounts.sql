-- 045_channel_accounts.sql — Faz 5 / 5.1: kanal hesapları Ayarlar'dan (plan K2, K4, K8).
--
-- SMS, WhatsApp ve e-posta (SMTP) sağlayıcı bilgileri artık .env yerine burada; gizli değer
-- (parola / API anahtarı / erişim belirteci) credentials_enc'te şifreli durur, hiç geri okunmaz.
-- Ekranda yalnız "ayarlı mı" ve son 4 hane görünür (secret_last4).
-- Kiracı başına kanal başına bir varsayılan hesap kullanılır (channel_default_uq, 007).
--
-- 1) Kanal türüne e-posta: SMTP hesabı da aynı tabloda (anket daveti e-postayla GİTMEZ, K8;
--    yalnız parola bağlantıları ve yönetici daveti).
-- 2) Açık ayarlar (adres, kullanıcı adı, gönderici, eşik …) ayrı jsonb'de: gizli değil.
-- 3) Son bağlantı durumu ve bakiye önbelleği (K4: sağlayıcıya en çok 5 dakikada bir sorulur).

-- 1) E-posta kanalı (yeni değer bu dosyada kullanılmaz: ADD VALUE işlem içinde güvenli)
ALTER TYPE dist.channel ADD VALUE IF NOT EXISTS 'email';

-- 2) + 3)
ALTER TABLE dist.channel_accounts
  ADD COLUMN settings        jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN secret_last4    text CHECK (secret_last4 IS NULL OR length(secret_last4) <= 4),
  ADD COLUMN last_success_at timestamptz,
  ADD COLUMN last_error_code text,
  ADD COLUMN balance         int,
  ADD COLUMN balance_at      timestamptz,
  ADD COLUMN updated_by      bigint REFERENCES iam.users(id),
  ADD COLUMN updated_at      timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT channel_accounts_settings_obj CHECK (jsonb_typeof(settings) = 'object'),
  ADD CONSTRAINT channel_accounts_balance_pair CHECK ((balance IS NULL) = (balance_at IS NULL));

COMMENT ON COLUMN dist.channel_accounts.provider IS
  'sürücü kimliği: iletimerkezi / meta / smtp (koddaki sürücü listesiyle aynı)';
COMMENT ON COLUMN dist.channel_accounts.credentials_enc IS
  'gizli değer, AES-GCM (anahtar etiketi channel-secret); geri okunmaz';
COMMENT ON COLUMN dist.channel_accounts.settings IS
  'gizli olmayan ayarlar: gönderici, kullanıcı adı, sunucu, düşük bakiye eşiği …';
COMMENT ON COLUMN dist.channel_accounts.secret_last4 IS 'gizli değerin son 4 hanesi (ekranda gösterilir)';
COMMENT ON COLUMN dist.channel_accounts.balance IS 'son okunan bakiye (SMS adedi); balance_at ile birlikte';
