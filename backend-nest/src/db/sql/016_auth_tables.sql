-- 016_auth_tables.sql — Faz 1 / Adım 5: oturum ve iki adımlı doğrulama (TOTP) tabloları.
--
-- Karar (2026-11-05): JWT yok. Oturum sunucuda tutulur, tarayıcıya yalnız httpOnly
-- çerez içinde oturum id'si gider (frontend'deki client.ts zaten credentials:'include').
-- TOTP (Google Authenticator tarzı 6 haneli kod) yalnız hassas (is_sensitive) izni
-- olan kullanıcılar için zorunludur; kuralın kendisi permission.guard içinde durur.

-- Açık oturumlar. Çerezdeki değer bu tablonun id'sidir (rastgele uuid).
CREATE TABLE iam.sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       bigint NOT NULL REFERENCES iam.users(id),
  ip            inet,                      -- denetim kaydı için
  user_agent    text,
  stepup_at     timestamptz,               -- son TOTP yeniden doğrulaması (hassas işlem öncesi)
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,      -- giriş + 8 saat
  revoked_at    timestamptz                -- çıkış yapıldı / yönetici kapattı
);
-- "Bu kullanıcının açık oturumları" ve "oturumlarımı kapat" sorguları için.
CREATE INDEX sessions_user_idx ON iam.sessions (user_id);
-- Gece temizliği: süresi geçmiş ve kapatılmış oturumları siler.
CREATE INDEX sessions_expires_idx ON iam.sessions (expires_at) WHERE revoked_at IS NULL;

-- Kullanıcı başına tek TOTP kurulumu.
CREATE TABLE iam.user_totp (
  user_id       bigint PRIMARY KEY REFERENCES iam.users(id),
  secret_enc    bytea NOT NULL,            -- uygulama anahtarıyla şifreli; düz metin saklanmaz
  confirmed_at  timestamptz,               -- NULL = kurulum yarım kaldı, kod henüz doğrulanmadı
  last_step     bigint,                    -- son kabul edilen zaman adımı: aynı kod ikinci kez geçmez
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Telefon kaybında girişi kurtaran tek kullanımlık kodlar (kurulumda 8 adet üretilir).
CREATE TABLE iam.totp_recovery_codes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       bigint NOT NULL REFERENCES iam.users(id),
  code_hash     bytea NOT NULL,            -- yalnız özet saklanır
  used_at       timestamptz,               -- dolduysa bu kod harcanmış
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);
-- "Bu kullanıcının kullanılmamış kurtarma kodları" sorgusu için.
CREATE INDEX totp_recovery_unused_idx ON iam.totp_recovery_codes (user_id) WHERE used_at IS NULL;

COMMENT ON TABLE iam.sessions IS 'açık panel oturumları; çerezdeki değer id kolonudur (JWT kullanılmıyor)';
COMMENT ON COLUMN iam.sessions.stepup_at IS 'hassas işlem öncesi TOTP yeniden doğrulaması; 5 dakika geçerli';
COMMENT ON TABLE iam.user_totp IS 'TOTP kurulumu; hassas izni olanlarda zorunlu';
COMMENT ON TABLE iam.totp_recovery_codes IS 'telefon kaybında kullanılan tek kullanımlık kodlar';
