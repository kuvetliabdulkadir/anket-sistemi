-- 061_event_attributes.sql — Olaya serbest alan (attributes) ve alan kayıt defteri.
--
-- Alan tanımı kuruma aittir (ad, tür, seçenekler); kodda sabit alan listesi yoktur. Olayda değerler
-- `attributes` jsonb içinde alan KODUYLA ('f_' + 10 hane) saklanır; alan silinse de eski değerler kalır.
-- kind: text | number | date | choice (choice için choices dolu).

ALTER TABLE dist.automation_events
  ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE dist.event_fields (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  code        text NOT NULL CHECK (code ~ '^f_[0-9a-f]{10}$'),
  label       text NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  name_key    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('text', 'number', 'date', 'choice')),
  choices     jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by  bigint REFERENCES iam.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name_key),
  UNIQUE (tenant_id, code)
);
