-- 064_portal.sql — Kurumun portalına bağlantı: otomatik aksiyon için talep açma ve durum geri akışı (plan 3).
--
-- Bağlantı kuruma tektir. driver: 'sandbox' (sahte portal, geliştirme/deneme) ya da 'http' (genel HTTP).
-- Gizli anahtarlar AES-GCM şifreli ('portal-secret' alt anahtarı); yalnız son 4 hane okunur.
-- Talep (ticket) her aksiyon için bir kez açılır; kapanış portaldan webhook ya da yoklama ile gelir.
CREATE TABLE act.portal_connections (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id          bigint NOT NULL UNIQUE REFERENCES sys.tenants(id),
  driver             text NOT NULL DEFAULT 'sandbox' CHECK (driver IN ('sandbox', 'http')),
  base_url           text CHECK (base_url IS NULL OR length(base_url) <= 300),
  create_path        text NOT NULL DEFAULT '/tickets' CHECK (length(create_path) <= 200),
  status_path        text NOT NULL DEFAULT '/tickets/{id}' CHECK (length(status_path) <= 200),
  auth_kind          text NOT NULL DEFAULT 'none' CHECK (auth_kind IN ('none', 'bearer', 'header')),
  auth_header        text CHECK (auth_header IS NULL OR length(auth_header) <= 80),
  secret_enc         bytea,
  secret_last4       text,
  webhook_secret_enc bytea,
  webhook_last4      text,
  enabled            boolean NOT NULL DEFAULT false,
  poll_enabled       boolean NOT NULL DEFAULT true,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE act.portal_tickets (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES sys.tenants(id),
  action_id    bigint NOT NULL UNIQUE REFERENCES act.actions(id) ON DELETE CASCADE,
  state        text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sent', 'failed', 'closed')),
  external_id  text,
  attempts     int NOT NULL DEFAULT 0,
  next_try_at  timestamptz NOT NULL DEFAULT now(),
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  closed_at    timestamptz
);
CREATE INDEX portal_tickets_due_idx ON act.portal_tickets (state, next_try_at) WHERE state IN ('pending', 'sent');
CREATE UNIQUE INDEX portal_tickets_ext_uq ON act.portal_tickets (tenant_id, external_id) WHERE external_id IS NOT NULL;
