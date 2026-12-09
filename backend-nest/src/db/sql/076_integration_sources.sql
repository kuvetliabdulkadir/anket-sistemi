-- 076_integration_sources.sql — Şirket sistemi (ÇİP) bağlantıları: kişi kaynağı (çekme) ve olay kaynağı (imza).
-- Kurum başına tür başına tek satır.
--   people: base_url + secret_enc (çekme ucunun API anahtarı) + settings (yollar, alan eşleme, sıklık…)
--   events: secret_enc = gelen olay isteklerinin HMAC imza anahtarı (doluysa imza zorunlu)
-- actor_id: zamanlanmış senkron bu süper yönetici adına çalışır ve denetime onun adıyla yazılır.
CREATE TABLE sys.integration_sources (
  tenant_id      bigint NOT NULL REFERENCES sys.tenants(id),
  kind           text NOT NULL CHECK (kind IN ('people', 'events')),
  enabled        boolean NOT NULL DEFAULT false,
  base_url       text CHECK (base_url IS NULL OR base_url ~ '^https?://'),
  secret_enc     bytea,
  secret_last4   text,
  settings       jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_id       bigint REFERENCES iam.users(id),
  last_run_at    timestamptz,
  last_status    text CHECK (last_status IN ('ok', 'blocked', 'failed')),
  last_error     text,
  last_batch_id  bigint REFERENCES people.import_batches(id) ON DELETE SET NULL,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind),
  CHECK ((secret_enc IS NULL) = (secret_last4 IS NULL))
);

COMMENT ON TABLE sys.integration_sources IS
  'Şirket sistemi bağlantıları: kişi kaynağı (zamanlanmış çekme) ve olay kaynağı (imza anahtarı).';

-- Dış uçtan (POST /api/external/events) gelen her istek: "son alınan olaylar ve hata sayıları" ekranı.
-- Satırların kendisi saklanmaz (kişisel veri); yalnız sayılar ve hata kodu.
CREATE TABLE dist.event_intake_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES sys.tenants(id),
  api_key_id   bigint REFERENCES sys.api_keys(id) ON DELETE SET NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  event_type   text,
  row_ct       integer NOT NULL DEFAULT 0,
  accepted_ct  integer NOT NULL DEFAULT 0,
  skipped_ct   integer NOT NULL DEFAULT 0,
  status       text NOT NULL CHECK (status IN ('ok', 'partial', 'rejected', 'bad_signature', 'needs_confirm')),
  error        text
);
CREATE INDEX event_intake_log_tenant_idx ON dist.event_intake_log (tenant_id, received_at DESC);

COMMENT ON TABLE dist.event_intake_log IS
  'Dış olay ucuna gelen istekler (sayılar ve hata kodu; satır içeriği saklanmaz). 90 günden eskisi silinir.';
