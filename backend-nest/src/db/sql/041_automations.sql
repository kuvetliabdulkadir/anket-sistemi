-- 041_automations.sql — Faz 3 / Adım 3.11: olay tetiklemeli otomatik gönderim (plan K9).
-- Sözleşme: frontend/packages/api/src/automations.ts
--
-- İşleyiş: dışarıdan gelen olay (şimdilik Excel ile içe aktarma ya da test) → kurala uyuyorsa
-- o kişi için TEK KİŞİLİK, isimli bir gönderim (dist.waves) planlanır. Böylece zamanlayıcı,
-- davet SMS'i, link + cihaz bağlama, hatırlatma (en çok 1) ve süre dolumu hazır altyapıyla çalışır.
-- Bu gönderimler automation_rule_id ile işaretlidir ve Gönderimler listesinde görünmez.

-- 1) Kural
CREATE TABLE dist.automation_rules (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  owner_id    bigint NOT NULL REFERENCES iam.users(id),
  survey_id   bigint REFERENCES survey.surveys(id),   -- taslak kuralda boş olabilir
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused')),
  event_type  text NOT NULL,
  config      jsonb NOT NULL,                        -- RuleConfig (sözleşme) olduğu gibi
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'draft' OR survey_id IS NOT NULL)
);
CREATE INDEX automation_rules_owner_idx ON dist.automation_rules (tenant_id, owner_id);
CREATE INDEX automation_rules_event_idx ON dist.automation_rules (tenant_id, event_type) WHERE status <> 'draft';

-- 2) Gelen olay (satış tamamlandı, servis teslim …). Telefon kişilerdeki gibi şifreli + kör indeks.
CREATE TABLE dist.automation_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id      bigint NOT NULL REFERENCES sys.tenants(id),
  event_type     text NOT NULL,
  occurred_on    date NOT NULL,                      -- işlem tarihi (Excel'de gün; saat yok)
  occurred_at    timestamptz NOT NULL,
  phone_enc      bytea,
  phone_bidx     bytea,
  phone_last4    char(4),
  name           text NOT NULL DEFAULT '—',
  dealer_unit_id bigint REFERENCES org.units(id),    -- boş = internet satışı
  category       text,
  source         text NOT NULL CHECK (source IN ('import', 'test', 'api')),
  created_by     bigint REFERENCES iam.users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);
-- Aynı kişinin aynı gün aynı olayı iki kez içe aktarılmaz (Excel tekrar yüklenirse)
CREATE UNIQUE INDEX automation_events_once_uq ON dist.automation_events (tenant_id, event_type, phone_bidx, occurred_on)
  WHERE source = 'import' AND phone_bidx IS NOT NULL;
CREATE INDEX automation_events_type_idx ON dist.automation_events (tenant_id, event_type, occurred_at);

-- 3) Olay × kural sonucu: planlandı (gönderim açıldı) ya da atlandı (sebebiyle).
--    "gönderildi / dolduruldu" ayrıca tutulmaz: gönderimin ve davetin durumundan okunur.
CREATE TABLE dist.automation_runs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rule_id     bigint NOT NULL REFERENCES dist.automation_rules(id) ON DELETE CASCADE,
  event_id    bigint NOT NULL REFERENCES dist.automation_events(id) ON DELETE CASCADE,
  person_id   bigint REFERENCES people.persons(id),
  wave_id     bigint REFERENCES dist.waves(id),
  skip_reason text CHECK (skip_reason IN ('frequency', 'no_phone', 'no_consent', 'filter', 'paused', 'recent')),
  planned_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rule_id, event_id),
  CHECK ((skip_reason IS NULL) = (wave_id IS NOT NULL))
);
CREATE INDEX automation_runs_rule_idx ON dist.automation_runs (rule_id, created_at DESC);
CREATE INDEX automation_runs_person_idx ON dist.automation_runs (rule_id, person_id, created_at DESC);

-- 4) Kuralın açtığı tek kişilik gönderim (Gönderimler listesinden ayrılır)
ALTER TABLE dist.waves ADD COLUMN automation_rule_id bigint REFERENCES dist.automation_rules(id);
CREATE INDEX waves_automation_idx ON dist.waves (automation_rule_id) WHERE automation_rule_id IS NOT NULL;
