<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * resp — yanıt toplama. Yanıt tablosunda davet/kişi FK'si YOK (isimli hariç).
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE resp.drafts (                  -- yarıda kalan anket (aynı linkle devam)
              invitation_id bigint PRIMARY KEY REFERENCES dist.invitations(id),
              version_id  bigint NOT NULL REFERENCES survey.versions(id),
              answers_ct  bytea NOT NULL,                -- token'dan türetilen anahtarla şifreli
              rev         int NOT NULL DEFAULT 0,
              cursor_key  text,                          -- kaldığı soru
              answered_ct smallint NOT NULL DEFAULT 0,
              visible_ct  smallint NOT NULL DEFAULT 0,
              updated_at  timestamptz NOT NULL DEFAULT now(),
              expires_at  timestamptz NOT NULL           -- gönderimden sonra silinir
            );

            CREATE TABLE resp.responses (
              id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),  -- rastgele (zaman sırası sızdırmaz)
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              wave_id     bigint NOT NULL REFERENCES dist.waves(id),
              version_id  bigint NOT NULL REFERENCES survey.versions(id),
              privacy_mode survey.privacy_mode NOT NULL,
              person_id   bigint REFERENCES people.persons(id),      -- yalnız isimli
              unit_id     bigint NOT NULL REFERENCES org.units(id),  -- yanıt anındaki birim
              unit_path   ltree NOT NULL,
              person_type people.person_type NOT NULL,
              dealer_unit_id bigint REFERENCES org.units(id),
              submitted_on date NOT NULL,                -- anonimde gün; isimlide submitted_at da dolar
              submitted_at timestamptz,
              duration_bucket text,                      -- <2 dk, 2–5 dk, ...
              quality_flags jsonb NOT NULL DEFAULT '{}', -- düz çizgi, çok hızlı ...
              is_test     boolean NOT NULL DEFAULT false,
              CHECK ((privacy_mode = 'named') = (person_id IS NOT NULL)),
              CHECK (privacy_mode = 'named' OR submitted_at IS NULL)
            );
            CREATE INDEX responses_wave_path_gist ON resp.responses USING gist (unit_path);
            CREATE INDEX responses_wave_idx ON resp.responses (wave_id) WHERE NOT is_test;

            CREATE TABLE resp.comments (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              response_id uuid NOT NULL REFERENCES resp.responses(id) ON DELETE CASCADE,
              question_id bigint NOT NULL REFERENCES survey.questions(id),
              text_ct     bytea NOT NULL,                -- orijinal (şifreli; "ham yorum gör" izni)
              text_masked text NOT NULL,                 -- [isim gizlendi] vb.
              masked_entities jsonb,
              sentiment   text                           -- yardımcı analiz
            );

            CREATE TABLE resp.answers (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              response_id uuid NOT NULL REFERENCES resp.responses(id) ON DELETE CASCADE,
              question_id bigint NOT NULL REFERENCES survey.questions(id),
              row_id      bigint REFERENCES survey.matrix_rows(id),        -- matris satırı
              option_id   bigint REFERENCES survey.question_options(id),   -- çoklu seçimde seçenek başına satır
              value_num   numeric(6,2),                  -- ölçek, NPS, evet=1/hayır=0
              value_date  date,
              comment_id  bigint REFERENCES resp.comments(id),             -- metin yanıtları / "Diğer"
              CHECK (num_nonnulls(option_id, value_num, value_date, comment_id) >= 1)
            );
            CREATE INDEX answers_response_idx ON resp.answers (response_id);
            CREATE INDEX answers_question_idx ON resp.answers (question_id);
            CREATE UNIQUE INDEX answers_once_uq ON resp.answers
              (response_id, question_id, COALESCE(row_id, 0), COALESCE(option_id, 0));
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP TABLE IF EXISTS resp.answers, resp.comments, resp.responses, resp.drafts CASCADE;
            SQL);
    }
};
