-- 037_report_tags.sql — Faz 2 / Adım 2.10: rapor etiketleri + soru bankası listesi.
-- Rapor etiketi: sorulara verilen boyut (Bağlılık, Yönetici…). Ayarlar → Rapor etiketleri.
-- Soruda ad olarak tutulur (survey.questions.dimension); yayındaki soru kilitli olduğu için
-- etiketin adı değişse de yayınlanmış soruların boyutu DEĞİŞMEZ (geçmiş raporlar bozulmaz).
CREATE TABLE survey.report_tags (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  active      boolean NOT NULL DEFAULT true,
  created_by  bigint REFERENCES iam.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- Asıl kontrol serviste (Türkçe harf kuralı); bu indeks aynı anda gelen iki isteğe karşı.
CREATE UNIQUE INDEX report_tags_name_uq ON survey.report_tags (tenant_id, lower(name));

-- Soru bankası listesi: kurumun onaylı soruları + kişinin kendi soruları
CREATE INDEX library_items_tenant_owner_idx ON survey.library_items (tenant_id, is_approved, created_by);
