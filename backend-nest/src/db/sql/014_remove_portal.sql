-- 014_remove_portal.sql — Faz 1 / Adım 3: portal entegrasyonunun şemadan çıkarılması.
--
-- Karar (2026-11-05): sistem portalın içine gömülmüyor, ayrı çalışıyor ve kendi giriş
-- paneli var (e-posta + parola, hassas izinlerde TOTP). Bu yüzden iam.users'taki portal
-- izi (portal_sub) ve ona dayanan kısıtlar düşüyor; yerine "e-posta ve parola zorunlu"
-- kısıtları geliyor. 001–013 dosyaları şemanın ilk hâli olarak olduğu gibi bırakılır,
-- değişiklik bu dosyayla yapılır.

-- 1) Portal kullanıcı kimliğine dayanan kısıtlar düşer.
ALTER TABLE iam.users DROP CONSTRAINT users_tenant_id_portal_sub_key;  -- UNIQUE (tenant_id, portal_sub)
ALTER TABLE iam.users DROP CONSTRAINT users_check2;  -- purged_at / password / portal_sub üçlüsü
ALTER TABLE iam.users DROP CONSTRAINT users_check3;  -- temizlenmiş kayıt kuralı (portal_sub'ı anıyor)

-- 2) Kolonun kendisi gider. (Tabloda satır yok; veri kaybı söz konusu değil.)
ALTER TABLE iam.users DROP COLUMN portal_sub;

-- 3) Yerine gelen kısıtlar: artık her kullanıcı e-posta + parola ile girer.
--    Temizlenmiş (purged) kayıtta kimlik alanları boşaltıldığı için o kayıt muaf tutulur.
ALTER TABLE iam.users
  ADD CONSTRAINT users_login_required_chk
      CHECK (purged_at IS NOT NULL OR (email IS NOT NULL AND password IS NOT NULL)),
  ADD CONSTRAINT users_purged_chk
      CHECK (purged_at IS NULL OR (status = 'passive' AND email IS NULL AND password IS NULL
                                   AND NOT is_super_admin));

-- 4) iam.purge_user: gövdesi aynı, yalnız "portal_sub = NULL" satırı çıkarılır.
--    (Kolon artık yok; fonksiyon olduğu gibi kalsa ilk çağrıda hata verirdi.)
CREATE OR REPLACE FUNCTION iam.purge_user(p_id bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM iam.users WHERE id = p_id AND status = 'passive' AND purged_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Yalnız pasif ve henüz temizlenmemiş kullanıcı temizlenebilir (id=%)', p_id;
  END IF;
  UPDATE iam.users
     SET name = 'Silinmiş kullanıcı #' || p_id, email = NULL, password = NULL,
         must_change_password = false, password_changed_at = NULL,
         failed_login_count = 0, locked_until = NULL,
         is_super_admin = false, purged_at = now()
   WHERE id = p_id;
  DELETE FROM iam.role_assignments WHERE user_id = p_id;
  DELETE FROM iam.special_grants WHERE user_id = p_id;
END $$;

COMMENT ON COLUMN iam.users.password IS 'bcrypt/argon2 özeti; zorunlu (yalnız temizlenmiş kayıtta NULL)';
COMMENT ON COLUMN iam.users.email IS 'kiracıda benzersiz (lower); zorunlu (yalnız temizlenmiş kayıtta NULL)';
