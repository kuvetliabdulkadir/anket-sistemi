-- =====================================================================
-- Kurumsal Anket Sistemi — PostgreSQL 16 şeması 
-- Kurallar:
--   * Her iş tablosunda tenant_id (ileride dışarıya satış için).
--   * Kayıtlar önce pasife alınır (status + deactivated_at). Süre dolunca
--     (sys.settings retention.*) temizleme işi kalıcı siler; geçmişe bağlı
--     kayıtta (kişi, kullanıcı) yalnız kişisel bilgiler silinir (purged_at).
--     Birimler bu kurala girmez: raporlar birim ağacına bağlıdır.
--   * Yanıt (resp.responses) davete / kişiye FK ile BAĞLANMAZ.
--     İsimli modda person_id dolar; anonim modda hiçbir kişi bağı tutulmaz.
--   * Rapor kırılımı yanıt anındaki birim yoluna göre (unit_path_snap).
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS ltree;
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()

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

-- ---------------------------------------------------------------------
-- Ortak enum'lar
-- ---------------------------------------------------------------------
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

