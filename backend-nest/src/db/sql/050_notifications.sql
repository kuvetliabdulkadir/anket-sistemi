-- 050_notifications.sql — panel bildirimleri (zil). 24 Kasım kararı: gönderim tamamlandı,
-- sonuçlar hazır, aksiyon atandı, aksiyon gecikti. Metin yazılırken Türkçe üretilir.
--
-- dedupe_key: aynı olay aynı kişiye iki kez düşmesin ("dispatch_done:<gönderim>").
-- Gecikmede anahtar güne bağlı ("action_overdue:<aksiyon>:<gün>"): her gün bir hatırlatma.

CREATE TABLE sys.notifications (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  user_id     bigint NOT NULL REFERENCES iam.users(id),
  kind        text NOT NULL CHECK (kind IN ('dispatch_done', 'results_open', 'action_assigned', 'action_overdue')),
  text        text NOT NULL,
  href        text,
  dedupe_key  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz,
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX notifications_user_idx ON sys.notifications (user_id, created_at DESC);
