-- ---------------------------------------------------------------------
-- Saklama süresi ve kalıcı silme
-- Süreler sys.settings'te (gün): retention.person_days, retention.user_days,
-- retention.role_days, retention.group_days, retention.template_days,
-- retention.channel_days (varsayılan 365), retention.import_days (30),
-- retention.audit_days (730, en az 365). Birimler kapsam dışı.
-- Worker süreci her gece süresi dolan pasif kayıtları bulur ve
-- aşağıdaki fonksiyonları çağırır; silinmeden 30 gün önce panelde uyarı listesi.
-- Grup: kalıcı silinir (üyeler cascade). Şablon ve kanal hesabı: kullanılmamışsa
-- silinir; gönderimde kullanılmışsa pasif kalır, kanal hesabının API bilgisi boşaltılır.
-- ---------------------------------------------------------------------

-- Kişi: geçmiş cevaplar ve davetler bağlı olduğundan satır kalır, kişisel bilgi silinir.
CREATE FUNCTION people.purge_person(p_id bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM people.persons WHERE id = p_id AND status = 'passive' AND purged_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Yalnız pasif ve henüz temizlenmemiş kişi temizlenebilir (id=%)', p_id;
  END IF;
  UPDATE people.persons
     SET first_name = 'Silinmiş', last_name = 'kişi #' || p_id,
         phone_enc = NULL, phone_bidx = NULL, phone_last4 = NULL,
         email_enc = NULL, external_ref = NULL, sms_ok = false, wa_ok = false,
         purged_at = now(), updated_at = now()
   WHERE id = p_id;
  DELETE FROM people.group_members WHERE person_id = p_id;
  UPDATE people.import_rows SET raw = '{}'::jsonb WHERE person_id = p_id;
  DELETE FROM resp.drafts d USING dist.invitations i
   WHERE d.invitation_id = i.id AND i.person_id = p_id;
END $$;

-- Kullanıcı: denetim kaydı ve gönderimler bağlı olduğundan satır kalır, kimlik silinir.
-- Aynı kişi yeniden açılırsa (admin veya portal) yeni kullanıcı olur.
CREATE FUNCTION iam.purge_user(p_id bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM iam.users WHERE id = p_id AND status = 'passive' AND purged_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Yalnız pasif ve henüz temizlenmemiş kullanıcı temizlenebilir (id=%)', p_id;
  END IF;
  UPDATE iam.users
     SET name = 'Silinmiş kullanıcı #' || p_id, email = NULL, password = NULL,
         portal_sub = NULL, must_change_password = false, password_changed_at = NULL,
         failed_login_count = 0, locked_until = NULL,
         is_super_admin = false, purged_at = now()
   WHERE id = p_id;
  DELETE FROM iam.role_assignments WHERE user_id = p_id;
  DELETE FROM iam.special_grants WHERE user_id = p_id;
END $$;

-- Rol: atamaları kaldırılır, rol kalıcı silinir (izinleri cascade ile gider).
CREATE FUNCTION iam.purge_role(p_id bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM iam.roles WHERE id = p_id AND status = 'passive' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Yalnız pasif rol silinebilir (id=%)', p_id;
  END IF;
  DELETE FROM iam.role_assignments WHERE role_id = p_id;
  DELETE FROM iam.roles WHERE id = p_id;
END $$;

-- Temizlenmiş kayıt yeniden aktifleştirilemez.
CREATE FUNCTION sys.block_reactivate_purged() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.purged_at IS NOT NULL AND NEW.status = 'active' THEN
    RAISE EXCEPTION 'Kalıcı olarak temizlenmiş kayıt yeniden aktifleştirilemez';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER persons_no_reactivate BEFORE UPDATE ON people.persons
  FOR EACH ROW EXECUTE FUNCTION sys.block_reactivate_purged();
CREATE TRIGGER users_no_reactivate BEFORE UPDATE ON iam.users
  FOR EACH ROW EXECUTE FUNCTION sys.block_reactivate_purged();
