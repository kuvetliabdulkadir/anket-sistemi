<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * org — birim ağacı (yerleşke, bina, departman, bölge, bayi).
 * org.unit_history.changed_by → iam.users FK'si iam migration'ında eklenir.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE org.unit_types (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              code        text NOT NULL,                -- campus, building, department, region, dealer
              name        text NOT NULL,                -- panelden düzenlenir
              is_dealer   boolean NOT NULL DEFAULT false,
              UNIQUE (tenant_id, code)
            );

            CREATE TABLE org.units (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              parent_id   bigint REFERENCES org.units(id),
              type_id     bigint NOT NULL REFERENCES org.unit_types(id),
              name        text NOT NULL,
              code        text,
              path        ltree NOT NULL,               -- ör. u1.u4.u17 (id tabanlı; ad değişince bozulmaz)
              depth       smallint NOT NULL,
              status      sys.record_status NOT NULL DEFAULT 'active',
              deactivated_at timestamptz,
              created_at  timestamptz NOT NULL DEFAULT now(),
              UNIQUE (tenant_id, code),
              CHECK (parent_id IS NULL OR parent_id <> id),
              CHECK ((status = 'passive') = (deactivated_at IS NOT NULL))
            );
            CREATE INDEX units_path_gist ON org.units USING gist (path);
            CREATE INDEX units_parent_idx ON org.units (parent_id);

            CREATE TABLE org.unit_history (             -- taşıma / yeniden adlandırma geçmişi (SCD2)
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              unit_id     bigint NOT NULL REFERENCES org.units(id),
              name        text NOT NULL,
              parent_id   bigint REFERENCES org.units(id),
              path        ltree NOT NULL,
              valid_from  timestamptz NOT NULL,
              valid_to    timestamptz,
              changed_by  bigint                         -- iam.users(id)
            );
            CREATE INDEX unit_history_unit_idx ON org.unit_history (unit_id, valid_from);
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP TABLE IF EXISTS org.unit_history, org.units, org.unit_types CASCADE;
            SQL);
    }
};
