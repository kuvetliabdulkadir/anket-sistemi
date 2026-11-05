<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Eklentiler, 10 mantıksal şema ve ortak enum tipleri.
 * Kaynak: docs/anket-sistemi-schema.sql (ham SQL, şema şema).
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE EXTENSION IF NOT EXISTS ltree;
            CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()

            -- Tekrarlanabilir migrate:fresh için şemaları baştan sıfırla.
            -- Laravel fresh yalnız tabloları (ve --drop-types ile tipleri) düşürür;
            -- bu set'in fonksiyonlarını ve şema içi artıklarını bırakır → ikinci fresh
            -- "function ... already exists" ile çakışırdı. Bu satır down() ile aynı:
            -- boş veritabanında IF EXISTS no-op, dolu şemaları CASCADE ile temizler.
            DROP SCHEMA IF EXISTS audit, act, report, resp, dist, survey, people, org, iam, sys CASCADE;

            CREATE SCHEMA IF NOT EXISTS sys;
            CREATE SCHEMA IF NOT EXISTS iam;
            CREATE SCHEMA IF NOT EXISTS org;
            CREATE SCHEMA IF NOT EXISTS people;
            CREATE SCHEMA IF NOT EXISTS survey;
            CREATE SCHEMA IF NOT EXISTS dist;
            CREATE SCHEMA IF NOT EXISTS resp;
            CREATE SCHEMA IF NOT EXISTS report;
            CREATE SCHEMA IF NOT EXISTS act;
            CREATE SCHEMA IF NOT EXISTS audit;

            CREATE TYPE sys.record_status   AS ENUM ('active','passive');
            CREATE TYPE people.person_type  AS ENUM ('employee','customer','stakeholder');
            CREATE TYPE survey.privacy_mode AS ENUM ('anonymous','named');   -- Anonim / İsimli
            CREATE TYPE survey.survey_state AS ENUM ('draft','scheduled','live','closed','archived');
            CREATE TYPE survey.version_state AS ENUM ('draft','published','retired');
            CREATE TYPE survey.question_type AS ENUM
              ('single','multi','scale5','nps','yes_no','short_text','long_text','date','dropdown','matrix',
               'semantic_diff',   -- anlamsal fark ölçeği: iki zıt kelime arası puan (value_num)
               'multi_text');     -- çoklu metin kutusu: tek soruda birkaç kısa alan (alan başına comment satırı)
            CREATE TYPE dist.wave_state     AS ENUM ('scheduled','sending','completed','stopped');
            CREATE TYPE dist.channel        AS ENUM ('sms','whatsapp');
            CREATE TYPE dist.delivery_state AS ENUM ('queued','sent','delivered','read','failed');
            CREATE TYPE dist.progress_state AS ENUM ('none','opened','started','completed','expired');
            CREATE TYPE act.action_state    AS ENUM ('planned','in_progress','blocked','done');
            CREATE TYPE act.priority        AS ENUM ('low','medium','high');
            SQL);
    }

    /**
     * Reverse the migrations.
     *
     * Eklentiler bırakılır (public'te, başka veritabanı nesneleri de kullanabilir).
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP SCHEMA IF EXISTS audit, act, report, resp, dist, survey, people, org, iam, sys CASCADE;
            SQL);
    }
};
