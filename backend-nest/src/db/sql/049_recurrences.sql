-- 049_recurrences.sql — Faz 6 / 6.6: tekrarlayan gönderim (plan K10–K14, G8–G11).
--
-- Sihirbaz "Tekrarla" seçilince gönderim değil BU KAYIT açılır; her dönemin gönderimini zamanlayıcı
-- üretir (ilk dönem dahil). Dönemde kitle yeniden çözülür, anketin o anki yayın sürümü kullanılır,
-- tanımlayanın o anki izinleri denetlenir (yoksa duraklar). Gönderim ayarları `template`'te: sihirbaz
-- gövdesi (kitle, kanallar, metin, gizlilik, hatırlatma …), zaman alanları hariç.

CREATE TABLE dist.recurrences (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES sys.tenants(id),
  survey_id    bigint NOT NULL REFERENCES survey.surveys(id),
  created_by   bigint NOT NULL REFERENCES iam.users(id),
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
  cadence      text NOT NULL CHECK (cadence IN ('monthly', 'quarterly', 'semiannual', 'yearly', 'weeks')),
  every_weeks  smallint CHECK (every_weeks BETWEEN 1 AND 26),
  start_on     date NOT NULL,
  send_time    text NOT NULL CHECK (send_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),   -- HH:MM, İstanbul
  open_days    smallint NOT NULL CHECK (open_days BETWEEN 1 AND 364),
  ends_on      date,
  max_runs     smallint CHECK (max_runs BETWEEN 2 AND 120),
  runs_done    integer NOT NULL DEFAULT 0 CHECK (runs_done >= 0),   -- açılan + atlanan dönem
  next_run_at  timestamptz,                                         -- bitince NULL
  template     jsonb NOT NULL CHECK (jsonb_typeof(template) = 'object'),
  pause_reason text CHECK (pause_reason IN ('manual', 'permission', 'survey')),
  last_error   text,                                                -- son atlanan dönemin sebebi
  last_run_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((cadence = 'weeks') = (every_weeks IS NOT NULL)),
  CHECK ((status = 'paused') = (pause_reason IS NOT NULL)),
  CHECK (status = 'ended' OR next_run_at IS NOT NULL)
);
COMMENT ON TABLE dist.recurrences IS 'tekrarlayan gönderim tanımı; dönem gönderimlerini zamanlayıcı üretir (049)';
COMMENT ON COLUMN dist.recurrences.template IS 'sihirbaz gövdesi (kitle, kanallar, metin, gizlilik, hatırlatma); zaman hariç';
COMMENT ON COLUMN dist.recurrences.runs_done IS 'kullanılan dönem sayısı (atlanan dahil); sıradaki dönem no = runs_done + 1';

-- Zamanlayıcı: vadesi gelen etkin tanımlar
CREATE INDEX recurrences_due_idx ON dist.recurrences (next_run_at) WHERE status = 'active';
CREATE INDEX recurrences_survey_idx ON dist.recurrences (survey_id);

-- Dönem gönderimi: hangi tanımın kaçıncı dönemi; aynı dönem iki kez açılamaz
ALTER TABLE dist.waves
  ADD COLUMN recurrence_id bigint REFERENCES dist.recurrences(id),
  ADD COLUMN period_no     integer CHECK (period_no >= 1),
  ADD CONSTRAINT waves_recurrence_pair CHECK ((recurrence_id IS NULL) = (period_no IS NULL));
CREATE UNIQUE INDEX waves_recurrence_period_uq ON dist.waves (recurrence_id, period_no)
  WHERE recurrence_id IS NOT NULL;
