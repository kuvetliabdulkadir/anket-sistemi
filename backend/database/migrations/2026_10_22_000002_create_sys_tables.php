<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * sys — kiracı, ayarlar, özellik bayrakları, dosyalar, outbox, idempotency.
 * sys.files.created_by → iam.users FK'si iam migration'ında eklenir.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE sys.tenants (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              name        text NOT NULL,
              slug        text NOT NULL UNIQUE,
              locale      text NOT NULL DEFAULT 'tr',
              timezone    text NOT NULL DEFAULT 'Europe/Istanbul',
              created_at  timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE sys.settings (
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              key         text   NOT NULL,              -- privacy.min_group, retention.person_days, ...
              value       jsonb  NOT NULL,
              updated_at  timestamptz NOT NULL DEFAULT now(),
              PRIMARY KEY (tenant_id, key)
            );

            CREATE TABLE sys.features (                 -- özellik bayrakları (ör. whatsapp, portal_login)
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              key         text   NOT NULL,
              enabled     boolean NOT NULL DEFAULT false,
              PRIMARY KEY (tenant_id, key)
            );

            CREATE TABLE sys.files (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              disk        text NOT NULL,
              path        text NOT NULL,
              mime        text NOT NULL,
              size_bytes  bigint NOT NULL,
              sha256      bytea NOT NULL,
              created_by  bigint,                       -- iam.users(id), FK iam migration'ında
              created_at  timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE sys.outbox (                   -- transactional outbox (kuyruğa güvenli olay aktarımı)
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              topic       text NOT NULL,
              payload     jsonb NOT NULL,
              created_at  timestamptz NOT NULL DEFAULT now(),
              processed_at timestamptz
            );
            CREATE INDEX outbox_pending_idx ON sys.outbox (created_at) WHERE processed_at IS NULL;

            CREATE TABLE sys.idempotency_keys (
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              key         text NOT NULL,
              request_hash bytea NOT NULL,
              response    jsonb,
              created_at  timestamptz NOT NULL DEFAULT now(),
              PRIMARY KEY (tenant_id, key)
            );
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP TABLE IF EXISTS sys.idempotency_keys, sys.outbox, sys.files,
                                 sys.features, sys.settings, sys.tenants;
            SQL);
    }
};
