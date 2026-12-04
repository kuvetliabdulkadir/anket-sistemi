-- 066_api_keys.sql — Dış sistemler (ÇİP vb.) için kuruma özel API anahtarı (plan 5).
-- Anahtarın kendisi saklanmaz: yalnız SHA-256 özeti (key_hash) ve ekranda tanımak için ilk 8 karakter (prefix).
-- scopes: 'events:write' (olay gönder), 'actions:read' (aksiyon durumu), 'actions:write' (aksiyon aç).
-- created_by: anahtarın işlemleri bu kullanıcı adına denetim kaydına yazılır (kurumun süper yöneticisi).
CREATE TABLE sys.api_keys (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES sys.tenants(id),
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  prefix       text NOT NULL,
  key_hash     text NOT NULL UNIQUE,
  scopes       text[] NOT NULL CHECK (cardinality(scopes) > 0
                 AND scopes <@ ARRAY['events:write', 'actions:read', 'actions:write']),
  created_by   bigint NOT NULL REFERENCES iam.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz,
  revoked_at   timestamptz,
  last_used_at timestamptz
);
CREATE INDEX api_keys_tenant_idx ON sys.api_keys (tenant_id);
