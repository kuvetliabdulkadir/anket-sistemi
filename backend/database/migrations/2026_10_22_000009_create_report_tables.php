<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * report — okuma modeli (toplamlar), kayıtlı görünümler, paylaşım, dışa aktarım.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE report.agg_participation (
              wave_id     bigint NOT NULL REFERENCES dist.waves(id),
              unit_path   ltree NOT NULL,
              person_type people.person_type NOT NULL,
              invited     int NOT NULL DEFAULT 0,
              delivered   int NOT NULL DEFAULT 0,
              opened      int NOT NULL DEFAULT 0,
              started     int NOT NULL DEFAULT 0,
              completed   int NOT NULL DEFAULT 0,
              PRIMARY KEY (wave_id, unit_path, person_type)
            );

            CREATE TABLE report.agg_question (
              wave_id     bigint NOT NULL REFERENCES dist.waves(id),
              question_id bigint NOT NULL REFERENCES survey.questions(id),
              row_key     text NOT NULL DEFAULT '',
              unit_path   ltree NOT NULL,
              person_type people.person_type NOT NULL,
              n           int NOT NULL,
              sum         numeric NOT NULL DEFAULT 0,
              sumsq       numeric NOT NULL DEFAULT 0,
              option_counts jsonb NOT NULL DEFAULT '{}',
              promoter    int NOT NULL DEFAULT 0,
              detractor   int NOT NULL DEFAULT 0,
              PRIMARY KEY (wave_id, question_id, row_key, unit_path, person_type)
            );
            CREATE INDEX agg_question_path_gist ON report.agg_question USING gist (unit_path);

            CREATE TABLE report.saved_views (           -- kayıtlı rapor görünümü / pano
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              owner_id    bigint NOT NULL REFERENCES iam.users(id),
              survey_id   bigint REFERENCES survey.surveys(id),
              name        text NOT NULL,
              config      jsonb NOT NULL,                -- filtreler, grafikler, yerleşim
              created_at  timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE report.shares (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              view_id     bigint NOT NULL REFERENCES report.saved_views(id) ON DELETE CASCADE,
              user_id     bigint REFERENCES iam.users(id),    -- kişiye
              unit_id     bigint REFERENCES org.units(id),    -- veya birim yöneticilerine
              expires_at  timestamptz,
              created_by  bigint NOT NULL REFERENCES iam.users(id),
              CHECK (num_nonnulls(user_id, unit_id) = 1)
            );

            CREATE TABLE report.exports (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              requested_by bigint NOT NULL REFERENCES iam.users(id),
              wave_id     bigint REFERENCES dist.waves(id),
              format      text NOT NULL CHECK (format IN ('xlsx','pdf','csv')),
              scope       jsonb NOT NULL,                -- birimler, filtreler (eşik kontrolünden geçmiş)
              file_id     bigint REFERENCES sys.files(id),
              state       text NOT NULL DEFAULT 'queued',
              created_at  timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE report.query_log (             -- fark saldırısı tespiti için filtre geçmişi
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              user_id     bigint NOT NULL REFERENCES iam.users(id),
              wave_id     bigint NOT NULL REFERENCES dist.waves(id),
              filter_sig  bytea NOT NULL,
              result_n    int NOT NULL,
              suppressed  boolean NOT NULL,
              created_at  timestamptz NOT NULL DEFAULT now()
            );
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP TABLE IF EXISTS report.query_log, report.exports, report.shares, report.saved_views,
                                 report.agg_question, report.agg_participation CASCADE;
            SQL);
    }
};
