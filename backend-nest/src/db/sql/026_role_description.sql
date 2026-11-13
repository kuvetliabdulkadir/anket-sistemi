-- 026_role_description.sql — Faz 1 / Adım 15: rol paketinin açıklaması.
--
-- Neden ayrı dosya: bu kolon önce 025'e yazılmıştı ama 025 o sırada çalıştırılmıştı
-- (göç bir kez uygulanır, sonradan eklenen satır çalışmaz). Ayrı dosyaya alınınca hem
-- mevcut veritabanı hem sıfırdan kurulum aynı sonuca varıyor.
--
-- Panelde paketler "Satış Müdürü — bayi anketlerini gönderir ve raporlarını görür" gibi
-- tek satırla listeleniyor (sözleşmedeki RolePackage.description). Zorunlu değil; boş
-- bırakılırsa '' tutulur, okuyan kod NULL ile boş metni ayırmak zorunda kalmaz.
ALTER TABLE iam.roles
  ADD COLUMN description text NOT NULL DEFAULT '';

COMMENT ON COLUMN iam.roles.description IS
  'paket açıklaması; panelde paketin ne işe yaradığını anlatan tek satır';

COMMENT ON COLUMN iam.roles.is_system IS
  'hazır paket: düzenlenemez ve pasife alınamaz, yalnız kopyalanabilir';
