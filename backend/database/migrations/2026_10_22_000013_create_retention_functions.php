<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Saklama süresi ve kalıcı silme fonksiyonları (gece çalışan temizleme işi çağırır).
 * Süreler sys.settings'te: retention.*_days; birimler kapsam dışı.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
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
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP FUNCTION IF EXISTS sys.block_reactivate_purged(), iam.purge_role(bigint),
                                    iam.purge_user(bigint), people.purge_person(bigint) CASCADE;
            SQL);
    }
};
