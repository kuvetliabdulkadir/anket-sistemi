<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * iam — yönetim kullanıcıları (e-posta + parola; isteğe bağlı portal HMAC ile JIT),
 * roller, izinler, kapsam. Portal girişi sys.features 'portal_login' ile açılır.
 * sys.files ve org.unit_history'nin kullanıcı FK'leri de burada eklenir.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE iam.users (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              portal_sub  text,                         -- portal kullanıcı id (HMAC paketindeki sub); portal kapalıysa NULL
              name        text NOT NULL,
              email       text,                         -- kiracıda benzersiz (lower); parolalı kullanıcıda zorunlu
              password    text,                         -- bcrypt/argon2 özeti; yalnız portalla gelen kullanıcıda NULL
              must_change_password boolean NOT NULL DEFAULT false,   -- geçici parola: ilk girişte değiştirmeli
              password_changed_at timestamptz,
              failed_login_count integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
              locked_until timestamptz,                 -- 10 hatalı deneme → 15 dk kilit
              is_super_admin boolean NOT NULL DEFAULT false,
              status      sys.record_status NOT NULL DEFAULT 'active',
              deactivated_at timestamptz,
              purged_at   timestamptz,                  -- kimliksizleştirildi (iam.purge_user)
              last_login_at timestamptz,
              created_at  timestamptz NOT NULL DEFAULT now(),
              UNIQUE (tenant_id, portal_sub),
              CHECK ((status = 'passive') = (deactivated_at IS NOT NULL)),
              CHECK (password IS NULL OR email IS NOT NULL),
              CHECK (purged_at IS NOT NULL OR password IS NOT NULL OR portal_sub IS NOT NULL),
              CHECK (purged_at IS NULL OR (status = 'passive' AND email IS NULL AND password IS NULL
                                           AND portal_sub IS NULL AND NOT is_super_admin))
            );
            CREATE UNIQUE INDEX users_tenant_email_uq ON iam.users (tenant_id, lower(email))
              WHERE email IS NOT NULL;

            CREATE TABLE iam.permissions (              -- kodda sabit enum; seeder yükler
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              name        text NOT NULL UNIQUE,         -- surveys.publish, reports.raw_comments ...
              module      text NOT NULL,
              is_sensitive boolean NOT NULL DEFAULT false   -- 🔒 işaretliler
            );

            CREATE TABLE iam.roles (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              name        text NOT NULL,
              is_system   boolean NOT NULL DEFAULT false,   -- hazır roller kopyalanabilir, silinemez
              status      sys.record_status NOT NULL DEFAULT 'active',  -- önce pasif, süre dolunca silinir
              deactivated_at timestamptz,
              UNIQUE (tenant_id, name),
              CHECK ((status = 'passive') = (deactivated_at IS NOT NULL)),
              CHECK (NOT is_system OR status = 'active')    -- hazır roller pasife alınamaz
            );

            CREATE TABLE iam.role_permissions (
              role_id       bigint NOT NULL REFERENCES iam.roles(id) ON DELETE CASCADE,
              permission_id bigint NOT NULL REFERENCES iam.permissions(id),
              PRIMARY KEY (role_id, permission_id)
            );

            CREATE TABLE iam.role_assignments (         -- izin × kapsam
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              user_id     bigint NOT NULL REFERENCES iam.users(id),
              role_id     bigint NOT NULL REFERENCES iam.roles(id),
              unit_id     bigint REFERENCES org.units(id),  -- NULL = tüm şirket
              unit_path   ltree,                            -- unit_id'nin path kopyası (sorgu hızı)
              include_descendants boolean NOT NULL DEFAULT true,
              survey_scope jsonb,                           -- isteğe bağlı: yalnız belirli anketler
              expires_at  timestamptz,
              granted_by  bigint REFERENCES iam.users(id),
              created_at  timestamptz NOT NULL DEFAULT now(),
              CHECK ((unit_id IS NULL) = (unit_path IS NULL))
            );
            CREATE INDEX role_assignments_user_idx ON iam.role_assignments (user_id);
            CREATE INDEX role_assignments_path_gist ON iam.role_assignments USING gist (unit_path);

            CREATE TABLE iam.special_grants (            -- 🔒 izinleri tek kullanıcıya, süreli
              id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              user_id       bigint NOT NULL REFERENCES iam.users(id),
              permission_id bigint NOT NULL REFERENCES iam.permissions(id),
              reason        text NOT NULL,
              granted_by    bigint NOT NULL REFERENCES iam.users(id),
              expires_at    timestamptz,
              created_at    timestamptz NOT NULL DEFAULT now(),
              CHECK (granted_by <> user_id)                -- kendi kendine yetki veremez
            );

            ALTER TABLE sys.files ADD FOREIGN KEY (created_by) REFERENCES iam.users(id);
            ALTER TABLE org.unit_history ADD FOREIGN KEY (changed_by) REFERENCES iam.users(id);
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP TABLE IF EXISTS iam.special_grants, iam.role_assignments, iam.role_permissions,
                                 iam.roles, iam.permissions, iam.users CASCADE;
            SQL);
    }
};
