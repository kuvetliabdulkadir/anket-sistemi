<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * people — anket alan kişiler, gruplar, Excel içe aktarma.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE people.persons (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              type        people.person_type NOT NULL,
              first_name  text NOT NULL,
              last_name   text NOT NULL,
              phone_enc   bytea,                          -- uygulama katmanında şifreli
              phone_bidx  bytea,                          -- HMAC kör indeks (tekrar kontrolü / arama)
              phone_last4 char(4),
              email_enc   bytea,
              external_ref text,                          -- sicil no / cari kod
              unit_id     bigint NOT NULL REFERENCES org.units(id),
              dealer_unit_id bigint REFERENCES org.units(id),   -- yalnız müşteri tipinde
              sms_ok      boolean NOT NULL DEFAULT true,
              wa_ok       boolean NOT NULL DEFAULT false,
              status      sys.record_status NOT NULL DEFAULT 'active',
              deactivated_at timestamptz,
              purged_at   timestamptz,                    -- kimliksizleştirildi (people.purge_person)
              created_at  timestamptz NOT NULL DEFAULT now(),
              updated_at  timestamptz NOT NULL DEFAULT now(),
              CHECK (dealer_unit_id IS NULL OR type = 'customer'),
              CHECK ((status = 'passive') = (deactivated_at IS NOT NULL)),
              CHECK (purged_at IS NULL OR (status = 'passive' AND phone_enc IS NULL AND phone_bidx IS NULL
                     AND phone_last4 IS NULL AND email_enc IS NULL AND external_ref IS NULL))
            );
            CREATE UNIQUE INDEX persons_phone_uq ON people.persons (tenant_id, phone_bidx)
              WHERE phone_bidx IS NOT NULL AND status = 'active';
            CREATE UNIQUE INDEX persons_extref_uq ON people.persons (tenant_id, external_ref)
              WHERE external_ref IS NOT NULL;
            CREATE INDEX persons_unit_idx ON people.persons (unit_id);

            CREATE TABLE people.unit_assignments (      -- kişinin birim geçmişi
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              person_id   bigint NOT NULL REFERENCES people.persons(id),
              unit_id     bigint NOT NULL REFERENCES org.units(id),
              valid_from  timestamptz NOT NULL,
              valid_to    timestamptz,
              CHECK (valid_to IS NULL OR valid_to > valid_from)
            );
            CREATE UNIQUE INDEX unit_assignments_open_uq ON people.unit_assignments (person_id)
              WHERE valid_to IS NULL;

            CREATE TABLE people.groups (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              name        text NOT NULL,
              is_dynamic  boolean NOT NULL DEFAULT false,
              rule        jsonb,                          -- dinamik grup kuralı (birim <@ yol VE tip = ...)
              created_by  bigint REFERENCES iam.users(id),
              last_used_at timestamptz,
              status      sys.record_status NOT NULL DEFAULT 'active',
              deactivated_at timestamptz,
              UNIQUE (tenant_id, name),
              CHECK ((status = 'passive') = (deactivated_at IS NOT NULL)),
              CHECK (is_dynamic = (rule IS NOT NULL))
            );

            CREATE TABLE people.group_members (         -- yalnız statik gruplar
              group_id    bigint NOT NULL REFERENCES people.groups(id) ON DELETE CASCADE,
              person_id   bigint NOT NULL REFERENCES people.persons(id),
              added_at    timestamptz NOT NULL DEFAULT now(),
              PRIMARY KEY (group_id, person_id)
            );

            CREATE TABLE people.import_batches (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              file_id     bigint NOT NULL REFERENCES sys.files(id),
              column_map  jsonb NOT NULL,
              state       text NOT NULL DEFAULT 'validating',  -- validating/ready/applied/failed
              added_ct    int NOT NULL DEFAULT 0,
              updated_ct  int NOT NULL DEFAULT 0,
              error_ct    int NOT NULL DEFAULT 0,
              created_by  bigint NOT NULL REFERENCES iam.users(id),
              created_at  timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE people.import_rows (
              batch_id    bigint NOT NULL REFERENCES people.import_batches(id) ON DELETE CASCADE,
              row_no      int NOT NULL,
              raw         jsonb NOT NULL,
              outcome     text,                           -- add/update/skip/error
              errors      jsonb,
              person_id   bigint REFERENCES people.persons(id),
              PRIMARY KEY (batch_id, row_no)
            );
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP TABLE IF EXISTS people.import_rows, people.import_batches, people.group_members,
                                 people.groups, people.unit_assignments, people.persons CASCADE;
            SQL);
    }
};
