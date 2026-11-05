<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Gizlilik koruması: yayından sonra gizlilik modu ve sorular değişmez,
 * anonim gönderimde davete zaman izi bırakılmaz.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE FUNCTION dist.lock_privacy_mode() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
              IF NEW.privacy_mode <> OLD.privacy_mode AND OLD.state <> 'scheduled' THEN
                RAISE EXCEPTION 'Gönderim başladıktan sonra gizlilik modu değiştirilemez';
              END IF;
              RETURN NEW;
            END $$;
            CREATE TRIGGER waves_lock_privacy BEFORE UPDATE ON dist.waves
              FOR EACH ROW EXECUTE FUNCTION dist.lock_privacy_mode();

            -- Anonim gönderimde davete zaman izi bırakılmaz: tamamlama yalnız progress_state ile
            -- (evet/hayır) tutulur, açılış/başlama saati yazılmaz, gönderimde kira bilgisi temizlenir.
            -- Böylece davet tablosu, yanıttaki gün bilgisiyle kişi bazında eşleştirilemez.
            CREATE FUNCTION dist.guard_anon_invitation() RETURNS trigger LANGUAGE plpgsql AS $$
            DECLARE mode survey.privacy_mode;
            BEGIN
              SELECT privacy_mode INTO mode FROM dist.waves WHERE id = NEW.wave_id;
              IF mode = 'anonymous' THEN
                IF NEW.opened_at IS NOT NULL OR NEW.started_at IS NOT NULL THEN
                  RAISE EXCEPTION 'Anonim gönderimde açılış/başlama saati tutulmaz';
                END IF;
                IF NEW.progress_state = 'completed' THEN
                  NEW.lease_holder := NULL;
                  NEW.lease_until  := NULL;
                END IF;
              END IF;
              RETURN NEW;
            END $$;
            CREATE TRIGGER invitations_anon_guard BEFORE INSERT OR UPDATE ON dist.invitations
              FOR EACH ROW EXECUTE FUNCTION dist.guard_anon_invitation();

            CREATE FUNCTION survey.lock_published() RETURNS trigger LANGUAGE plpgsql AS $$
            DECLARE st survey.version_state;
            BEGIN
              SELECT state INTO st FROM survey.versions
               WHERE id = COALESCE(NEW.version_id, OLD.version_id);
              IF st <> 'draft' THEN
                RAISE EXCEPTION 'Yayındaki sürümün soruları değiştirilemez; yeni sürüm oluşturun';
              END IF;
              RETURN COALESCE(NEW, OLD);
            END $$;
            CREATE TRIGGER questions_lock BEFORE INSERT OR UPDATE OR DELETE ON survey.questions
              FOR EACH ROW EXECUTE FUNCTION survey.lock_published();
            CREATE TRIGGER sections_lock BEFORE INSERT OR UPDATE OR DELETE ON survey.sections
              FOR EACH ROW EXECUTE FUNCTION survey.lock_published();
            CREATE TRIGGER logic_lock BEFORE INSERT OR UPDATE OR DELETE ON survey.logic_rules
              FOR EACH ROW EXECUTE FUNCTION survey.lock_published();

            -- Kapsam sorgusu örneği (Policy / global scope):
            --   SELECT ... FROM report.agg_question a
            --    WHERE a.wave_id = $1
            --      AND a.unit_path <@ ANY($2::ltree[])   -- kullanıcının role_assignments.unit_path listesi
            --    GROUP BY ... HAVING sum(n) >= (SELECT min_group FROM dist.waves WHERE id = $1);
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP FUNCTION IF EXISTS survey.lock_published(), dist.guard_anon_invitation(),
                                    dist.lock_privacy_mode() CASCADE;
            SQL);
    }
};
