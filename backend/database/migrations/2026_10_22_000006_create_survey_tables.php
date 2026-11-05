<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * survey — anket, sürüm, bölüm, soru, mantık, şablon, soru bankası.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE survey.categories (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              name        text NOT NULL,
              UNIQUE (tenant_id, name)
            );

            CREATE TABLE survey.themes (                -- görsel tema (logo, renk)
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              name        text NOT NULL,
              config      jsonb NOT NULL
            );

            CREATE TABLE survey.surveys (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              title       text NOT NULL,
              category_id bigint REFERENCES survey.categories(id),
              owner_id    bigint NOT NULL REFERENCES iam.users(id),
              owner_unit_id bigint REFERENCES org.units(id),   -- sahiplik kapsamı
              theme_id    bigint REFERENCES survey.themes(id),
              state       survey.survey_state NOT NULL DEFAULT 'draft',
              created_at  timestamptz NOT NULL DEFAULT now(),
              archived_at timestamptz
            );

            CREATE TABLE survey.versions (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              survey_id   bigint NOT NULL REFERENCES survey.surveys(id),
              no          int NOT NULL,                  -- v1, v2 ...
              state       survey.version_state NOT NULL DEFAULT 'draft',
              draft_doc   jsonb,                         -- editörün çalışma kopyası
              draft_rev   int NOT NULL DEFAULT 0,        -- If-Match çakışma kontrolü
              definition  jsonb,                         -- yayın anındaki değişmez anlık görüntü
              definition_hash bytea,
              parent_version_id bigint REFERENCES survey.versions(id),
              published_at timestamptz,
              UNIQUE (survey_id, no),
              CHECK (state = 'draft' OR (definition IS NOT NULL AND published_at IS NOT NULL))
            );
            CREATE UNIQUE INDEX versions_one_draft_uq ON survey.versions (survey_id) WHERE state = 'draft';

            CREATE TABLE survey.sections (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              version_id  bigint NOT NULL REFERENCES survey.versions(id) ON DELETE CASCADE,
              title       text NOT NULL,
              sort        int NOT NULL,
              UNIQUE (version_id, sort) DEFERRABLE INITIALLY DEFERRED
            );

            CREATE TABLE survey.questions (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              version_id  bigint NOT NULL REFERENCES survey.versions(id) ON DELETE CASCADE,
              section_id  bigint REFERENCES survey.sections(id) ON DELETE SET NULL,
              key         text NOT NULL,                 -- Q1, Q2 ... (hesaplanan metriklerde kullanılır)
              lineage_id  uuid NOT NULL DEFAULT gen_random_uuid(),  -- sürümler arası aynı soru → eğilim
              type        survey.question_type NOT NULL,
              text        text NOT NULL,
              help_text   text,
              required    boolean NOT NULL DEFAULT false,
              settings    jsonb NOT NULL DEFAULT '{}',   -- max_select, karakter sınırı, uç etiketler ...
              dimension   text,                          -- boyut (ör. Kariyer gelişimi)
              reverse     boolean NOT NULL DEFAULT false,-- ters kutuplu madde
              is_outcome  boolean NOT NULL DEFAULT false,-- eNPS / genel memnuniyet
              library_item_id bigint,                    -- survey.library_items(id), FK aşağıda
              sort        int NOT NULL,
              UNIQUE (version_id, key),
              UNIQUE (version_id, sort) DEFERRABLE INITIALLY DEFERRED
            );
            CREATE INDEX questions_lineage_idx ON survey.questions (lineage_id);

            CREATE TABLE survey.question_options (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              question_id bigint NOT NULL REFERENCES survey.questions(id) ON DELETE CASCADE,
              value       text NOT NULL,                 -- raporda sabit kod
              label       text NOT NULL,
              score       numeric(5,2),
              is_other    boolean NOT NULL DEFAULT false,-- "Diğer" → metin kutusu
              sort        int NOT NULL,
              UNIQUE (question_id, value)
            );

            CREATE TABLE survey.matrix_rows (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              question_id bigint NOT NULL REFERENCES survey.questions(id) ON DELETE CASCADE,
              row_key     text NOT NULL,
              label       text NOT NULL,
              sort        int NOT NULL,
              UNIQUE (question_id, row_key)
            );

            CREATE TABLE survey.logic_rules (           -- koşullu gösterim (JSONLogic)
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              version_id  bigint NOT NULL REFERENCES survey.versions(id) ON DELETE CASCADE,
              target_question_id bigint NOT NULL REFERENCES survey.questions(id) ON DELETE CASCADE,
              condition   jsonb NOT NULL,                -- yalnız önceki sorulara bağlanabilir (uygulamada denetlenir)
              action      text NOT NULL DEFAULT 'show'
            );

            CREATE TABLE survey.library_items (         -- soru bankası
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint REFERENCES sys.tenants(id),   -- NULL = sistem sorusu
              type        survey.question_type NOT NULL,
              text        text NOT NULL,
              payload     jsonb NOT NULL,                -- seçenekler, ayarlar, matris satırları
              tags        text[] NOT NULL DEFAULT '{}',
              lineage_id  uuid NOT NULL DEFAULT gen_random_uuid(),
              use_count   int NOT NULL DEFAULT 0,
              is_approved boolean NOT NULL DEFAULT false,
              created_by  bigint REFERENCES iam.users(id)
            );
            ALTER TABLE survey.questions ADD FOREIGN KEY (library_item_id) REFERENCES survey.library_items(id);

            CREATE TABLE survey.templates (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint REFERENCES sys.tenants(id),   -- NULL = sistem şablonu
              name        text NOT NULL,
              purpose     text,
              category_id bigint REFERENCES survey.categories(id),
              suggested_audience people.person_type,
              suggested_mode survey.privacy_mode NOT NULL DEFAULT 'anonymous',
              definition  jsonb NOT NULL,                -- version.definition ile aynı biçim
              source_version_id bigint REFERENCES survey.versions(id),  -- "anketi şablon olarak kaydet"
              created_by  bigint REFERENCES iam.users(id),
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
            DROP TABLE IF EXISTS survey.templates, survey.library_items, survey.logic_rules,
                                 survey.matrix_rows, survey.question_options, survey.questions,
                                 survey.sections, survey.versions, survey.surveys, survey.themes,
                                 survey.categories CASCADE;
            SQL);
    }
};
