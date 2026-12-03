-- 059_event_types.sql — Kuruma özel olay türleri.
--
-- Hazır üç tür (satış, servis, sipariş) kodda sabit kalır. Excel olay yüklemesinde satırda tür adı
-- varsa ve sistemde yoksa burada yeni tür açılır. Kural ve olaylarda `code` saklanır (sabit ASCII,
-- 'c_' + 10 hane); `label` sonradan değişebilir. name_key = fold edilmiş ad (eşleştirme anahtarı).
-- dist.automation_rules.event_type ve dist.automation_events.event_type düz metin olduğu için
-- bu tabloya yabancı anahtar YOKTUR; silmede kullanım sayımı serviste yapılır.

CREATE TABLE dist.event_types (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  code        text NOT NULL CHECK (code ~ '^c_[0-9a-f]{10}$'),
  label       text NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  name_key    text NOT NULL,
  created_by  bigint REFERENCES iam.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name_key),
  UNIQUE (tenant_id, code)
);
