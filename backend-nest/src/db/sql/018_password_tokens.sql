-- 018_password_tokens.sql — Faz 1: davet ve parola sıfırlama bağlantıları.
--
-- Karar (2026-11-06, kullanıcı): yönetici kullanıcının parolasını BELİRLEMEZ.
-- Yönetici yalnız ad + e-posta girer; kullanıcıya tek kullanımlık bir bağlantı gider ve
-- parolasını kendisi kurar. Parola hiçbir zaman e-postada veya yöneticinin elinde olmaz.
-- Aynı mekanizma "parolamı unuttum" için de kullanılır.

-- 1) Parolasız kullanıcı artık geçerli: daveti henüz kullanmamış kişi böyle durur.
--    E-posta yine zorunlu (bağlantı oraya gidiyor). "Parolası var mı" sorusu artık
--    "hesabını etkinleştirmiş mi" demek.
ALTER TABLE iam.users DROP CONSTRAINT users_login_required_chk;
ALTER TABLE iam.users
  ADD CONSTRAINT users_email_required_chk
      CHECK (purged_at IS NOT NULL OR email IS NOT NULL);

COMMENT ON COLUMN iam.users.password IS 'argon2 özeti; NULL = davet bağlantısı henüz kullanılmadı (hesap etkin değil)';

-- 2) Bağlantı kayıtları. Bağlantıdaki değer SAKLANMAZ, yalnız özeti tutulur:
--    veritabanını okuyan biri kimsenin hesabını ele geçiremez.
CREATE TABLE iam.password_tokens (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES iam.users(id),
  token_hash  bytea NOT NULL UNIQUE,          -- sha256(bağlantıdaki değer)
  purpose     text NOT NULL CHECK (purpose IN ('invite', 'reset')),
  expires_at  timestamptz NOT NULL,           -- oluşturma + 24 saat
  used_at     timestamptz,                    -- doluysa bağlantı harcanmış
  created_by  bigint REFERENCES iam.users(id),-- daveti üreten yönetici; sıfırlamada NULL
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- "Bu kullanıcının kullanılmamış bağlantısı" sorgusu ve temizlik için.
CREATE INDEX password_tokens_user_idx ON iam.password_tokens (user_id) WHERE used_at IS NULL;
CREATE INDEX password_tokens_expires_idx ON iam.password_tokens (expires_at);

COMMENT ON TABLE iam.password_tokens IS 'davet ve parola sıfırlama bağlantıları; bağlantıdaki değer saklanmaz, yalnız özeti';
COMMENT ON COLUMN iam.password_tokens.purpose IS 'invite: ilk parola kurulumu · reset: parolamı unuttum';
