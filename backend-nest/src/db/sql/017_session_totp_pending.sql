-- 017_session_totp_pending.sql — Faz 1 / Adım 8 eki: oturumun "TOTP bekliyor" durumu.
--
-- Giriş iki aşamalı olabiliyor: e-posta + parola doğru ama kullanıcının TOTP'si varsa
-- oturum açılır, ancak kod girilene kadar YETKİLENDİRİLMEZ. Bu ara durumu tutacak bir
-- yer gerekiyordu; 016'daki tabloya küçük bir kolon ekleniyor.
--
-- Neden ayrı kolon: stepup_at'i bu iş için kullanmak iki farklı anlamı (girişi tamamlama /
-- hassas işlem öncesi yeniden doğrulama) tek alana yıkardı.

ALTER TABLE iam.sessions
  ADD COLUMN totp_pending boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN iam.sessions.totp_pending IS 'true: parola doğru ama TOTP kodu bekleniyor; oturum yalnız kod doğrulama ve çıkış için geçerli';
