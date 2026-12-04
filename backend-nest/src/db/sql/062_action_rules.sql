-- 062_action_rules.sql — Otomatik aksiyon kuralı + yönlendirme tablosu (plan 1b).
--
-- Kural: hangi ankette, hangi koşulda (düşük puan ya da "iletişime geçelim" evet) aksiyon açılsın.
-- Yönlendirme: kural başına sıralı satırlar, ilk uyan kazanır; SON satır varsayılan (match.kind='default') olmalı
-- (serviste denetlenir). Aksiyonu açan tetikleyici sonraki adımdadır; bu göç yalnız tanımları ve act.actions
-- kaynak izini ekler. Anonim gönderimde 'respondent_unit_manager' hedefi çalışma anında atlanır (anonimlik).

CREATE TABLE dist.action_rules (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  survey_id   bigint NOT NULL REFERENCES survey.surveys(id),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  condition   jsonb NOT NULL CHECK (jsonb_typeof(condition) = 'object'),
  title_tpl   text NOT NULL CHECK (length(title_tpl) BETWEEN 1 AND 200),
  desc_tpl    text CHECK (desc_tpl IS NULL OR length(desc_tpl) <= 4000),
  priority    act.priority NOT NULL DEFAULT 'medium',
  due_days    int NOT NULL DEFAULT 14 CHECK (due_days BETWEEN 1 AND 365),
  created_by  bigint REFERENCES iam.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);
CREATE INDEX action_rules_survey_idx ON dist.action_rules (tenant_id, survey_id);

CREATE TABLE dist.action_routes (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rule_id         bigint NOT NULL REFERENCES dist.action_rules(id) ON DELETE CASCADE,
  position        int NOT NULL CHECK (position >= 1),
  -- {kind:'default'} | {kind:'field', field:'f_…', value:'…'} | {kind:'unit', unitId:'…'} (alt ağaç dahil)
  match           jsonb NOT NULL CHECK (jsonb_typeof(match) = 'object'),
  target_kind     text NOT NULL CHECK (target_kind IN ('user', 'unit_manager', 'respondent_unit_manager', 'field_person')),
  target_user_id  bigint REFERENCES iam.users(id),
  target_unit_id  bigint REFERENCES org.units(id),
  target_field    text,   -- field_person: değeri kullanıcının e-postası olan olay alanı kodu
  UNIQUE (rule_id, position),
  CHECK (target_kind <> 'user' OR target_user_id IS NOT NULL),
  CHECK (target_kind <> 'unit_manager' OR target_unit_id IS NOT NULL),
  CHECK (target_kind <> 'field_person' OR target_field IS NOT NULL)
);

-- Aksiyonun kaynağı: elle mi, kuraldan mı
ALTER TABLE act.actions
  ADD COLUMN source  text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'rule')),
  ADD COLUMN rule_id bigint REFERENCES dist.action_rules(id) ON DELETE SET NULL;
CREATE INDEX actions_rule_idx ON act.actions (rule_id) WHERE rule_id IS NOT NULL;
