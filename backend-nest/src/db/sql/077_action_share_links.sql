-- 077_action_share_links.sql — Aksiyon tekil cevap iletişim tercihi + girişsiz cihaz-kilitli paylaşım linki (OTP destekli).
ALTER TABLE act.actions
  ADD COLUMN IF NOT EXISTS contact_consent text CHECK (contact_consent IN ('yes', 'no'));

CREATE TABLE IF NOT EXISTS act.share_links (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id           bigint NOT NULL REFERENCES sys.tenants(id) ON DELETE CASCADE,
  action_id           bigint NOT NULL REFERENCES act.actions(id) ON DELETE CASCADE,
  owner_id            bigint NOT NULL REFERENCES iam.users(id) ON DELETE CASCADE,
  token_hash          bytea NOT NULL UNIQUE,
  claimed_device_hash bytea,
  otp_hash            bytea,
  otp_expires_at      timestamptz,
  otp_attempts        int NOT NULL DEFAULT 0,
  otp_sent_at         timestamptz,
  expires_at          timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS share_links_action_idx ON act.share_links (action_id);
