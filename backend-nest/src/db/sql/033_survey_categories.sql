-- 033_survey_categories.sql — Faz 2 / Adım 2.2: anket kategorileri gerçek uca geçiyor.
--
-- 1) Ayarlar ekranı kategoriyi kimin açtığını gösteriyor (sözleşmede CategoryAdmin.createdBy).
ALTER TABLE survey.categories ADD COLUMN created_by bigint REFERENCES iam.users(id);

-- 2) Ad tekilliği yalnız AKTİF kategoriler arasında ve büyük/küçük harf duyarsız.
--    Eski kısıt pasif kategorinin adını sonsuza dek kilitliyordu: birleştirilip pasife alınan
--    "İSG" yüzünden yeni "İSG" açılamıyordu. Türkçe harf kuralı (İ/ı) serviste; bu indeks
--    yalnız eşzamanlı iki isteğe karşı son savunma.
ALTER TABLE survey.categories DROP CONSTRAINT categories_tenant_id_name_key;
CREATE UNIQUE INDEX categories_active_name_uq ON survey.categories (tenant_id, lower(name))
  WHERE active;
