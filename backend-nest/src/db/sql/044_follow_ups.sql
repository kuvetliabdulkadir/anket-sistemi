-- 044_follow_ups.sql — Faz 4 / 4.11: otomasyon takip listesi (plan K14, sözleşmede K17-a).
--
-- Otomatik gönderilen (her zaman isimli) müşteri anketinin sonunda, kuralda takip açıksa
-- "İletişime geçelim mi?" sorusu çıkar. Yalnız "Evet" diyen müşteri takip listesine düşer:
-- bu tablodaki satırın VARLIĞI izin kaydıdır. "Hayır" ya da boş cevap hiç saklanmaz.
-- Satır cevaba bağlı: saklama süresi dolup cevap silinince takip satırı da gider.
-- Durum ve not satış/servis ekibinin iş takibi için; her değişiklik denetim kaydına yazılır.

CREATE TABLE dist.follow_ups (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  rule_id     bigint NOT NULL REFERENCES dist.automation_rules(id) ON DELETE CASCADE,
  response_id uuid NOT NULL UNIQUE REFERENCES resp.responses(id) ON DELETE CASCADE,
  low         boolean NOT NULL,                  -- kuralın düşük puan sınırına göre (NPS / ölçek)
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'called', 'resolved')),
  note        text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  consented_at timestamptz NOT NULL DEFAULT now(), -- "Evet" cevabının zamanı
  updated_by  bigint REFERENCES iam.users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX follow_ups_rule_idx ON dist.follow_ups (rule_id, status);

COMMENT ON TABLE dist.follow_ups IS
  'otomasyon takip listesi: satırın varlığı müşterinin "iletişime geçin" iznidir (K17-a); cevapla birlikte silinir';
COMMENT ON COLUMN dist.follow_ups.low IS 'düşük puan: kuralın followUp.npsMax / scaleMax sınırının altında ya da eşit';
