<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * act — aksiyon takibi.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE act.actions (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              title       text NOT NULL,
              description text,
              owner_id    bigint NOT NULL REFERENCES iam.users(id),
              unit_id     bigint REFERENCES org.units(id),
              wave_id     bigint REFERENCES dist.waves(id),
              question_lineage_id uuid,                  -- ilgili soru (sürümden bağımsız)
              priority    act.priority NOT NULL DEFAULT 'medium',
              state       act.action_state NOT NULL DEFAULT 'planned',
              due_on      date,
              baseline    jsonb,                         -- {"score":3.5,"n":428}
              outcome     jsonb,                         -- takip anketinden sonraki ölçüm
              follow_up_wave_id bigint REFERENCES dist.waves(id),
              created_by  bigint NOT NULL REFERENCES iam.users(id),
              created_at  timestamptz NOT NULL DEFAULT now(),
              done_at     timestamptz
            );
            -- "Gecikmiş" durum değil: due_on < current_date AND state <> 'done' ile hesaplanır.

            CREATE TABLE act.followers (
              action_id   bigint NOT NULL REFERENCES act.actions(id) ON DELETE CASCADE,
              user_id     bigint NOT NULL REFERENCES iam.users(id),
              PRIMARY KEY (action_id, user_id)
            );

            CREATE TABLE act.updates (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              action_id   bigint NOT NULL REFERENCES act.actions(id) ON DELETE CASCADE,
              author_id   bigint NOT NULL REFERENCES iam.users(id),
              note        text,
              changes     jsonb,                         -- {"state":["planned","in_progress"]}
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
            DROP TABLE IF EXISTS act.updates, act.followers, act.actions CASCADE;
            SQL);
    }
};
