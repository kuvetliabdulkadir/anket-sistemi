-- 028_person_roles.sql — Kişi Rolleri / Adım 1
--
-- Bir kişinin tek türü vardı (people.persons.type) ve aynı telefonla ikinci kayıt
-- açılamıyordu; mağazadan alışveriş yapan çalışan müşteri olarak görülemiyordu.
-- Bu göç rol kataloğunu ve kişi-rol bağını kuruyor, mevcut türleri oraya taşıyor.
--
-- İKİ ŞEY BİLEREK YAPILMADI (planın 1. adımından sapma, gerekçesi):
--   1. persons.type kolonu DÜŞMÜYOR. Düşürmek, henüz çoklu rolü bilmeyen tüm people/
--      groups/managers kodunu aynı anda kırardı. Kolon geçiş boyunca "ilk rol"ün
--      kopyası olarak duruyor; planın son göçünde (kod bittiğinde) düşecek.
--   2. people.person_type enum'ı da bu yüzden duruyor.
-- Bu depoda göçlerin geri alma (down) betiği yok; geri dönülebilirlik, verinin
-- kaybolmamasıyla sağlanıyor: tür bilgisi hem eski kolonda hem person_roles'ta.

-- ---------------------------------------------------------------------
-- 1. Rol kataloğu
-- ---------------------------------------------------------------------
-- Roller kuruma ait: Çalışan/Müşteri/Paydaş sistem rolü olarak gelir, kurum yenisini
-- ekleyebilir. Entegrasyon bağlanınca dış sistemin segmentleri de buraya düşecek.
-- code ASCII ve küçük harf: rapor anlık görüntülerinde metin olarak saklanıyor, ekran
-- adı (name) değişse bile geçmiş kayıtlar bozulmasın diye.
CREATE TABLE people.roles (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  code        text NOT NULL,
  name        text NOT NULL,
  is_system   boolean NOT NULL DEFAULT false,
  sort        int NOT NULL DEFAULT 0,
  status      sys.record_status NOT NULL DEFAULT 'active',
  CONSTRAINT roles_tenant_id_code_key UNIQUE (tenant_id, code),
  CONSTRAINT roles_code_check CHECK (code ~ '^[a-z][a-z0-9_]{0,30}$')
);

COMMENT ON TABLE people.roles IS
  'kişi rolü kataloğu; is_system olanlar silinemez (çalışan/müşteri/paydaş)';
COMMENT ON COLUMN people.roles.code IS
  'davet ve cevap anlık görüntülerinde saklanan kalıcı kod; ekran adı name kolonunda';

CREATE TABLE people.person_roles (
  person_id   bigint NOT NULL REFERENCES people.persons(id),
  role_id     bigint NOT NULL REFERENCES people.roles(id),
  PRIMARY KEY (person_id, role_id)
);

CREATE INDEX person_roles_role_idx ON people.person_roles (role_id);

COMMENT ON TABLE people.person_roles IS
  'kişi hangi rolleri taşıyor; bir kişinin en az bir rolü olur';

-- ---------------------------------------------------------------------
-- 2. Sistem rolleri her kiracıda hazır gelir
-- ---------------------------------------------------------------------
-- Kiracı birkaç yerde açılıyor (seed-admin komutu ve her e2e testi kendi kiracısını
-- ham SQL ile açıyor). Rolleri uygulama katmanında eklemek bu çağıranların hepsini
-- güncellemeyi gerektirirdi; tetikleyici tek yerde durup hiçbirini unutmuyor.
CREATE FUNCTION people.seed_system_roles() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO people.roles (tenant_id, code, name, is_system, sort) VALUES
    (NEW.id, 'employee',    'Çalışan', true, 10),
    (NEW.id, 'customer',    'Müşteri', true, 20),
    (NEW.id, 'stakeholder', 'Paydaş',  true, 30);
  RETURN NULL;
END;
$$;

CREATE TRIGGER tenants_seed_system_roles
  AFTER INSERT ON sys.tenants
  FOR EACH ROW EXECUTE FUNCTION people.seed_system_roles();

-- Var olan kiracılar için aynı üçlü (tetikleyici yalnız yeni satırda çalışır).
INSERT INTO people.roles (tenant_id, code, name, is_system, sort)
SELECT t.id, r.code, r.name, true, r.sort
FROM sys.tenants t
CROSS JOIN (VALUES
  ('employee',    'Çalışan', 10),
  ('customer',    'Müşteri', 20),
  ('stakeholder', 'Paydaş',  30)
) AS r(code, name, sort)
ON CONFLICT (tenant_id, code) DO NOTHING;

-- ---------------------------------------------------------------------
-- 3. Mevcut türler ilk rol olur
-- ---------------------------------------------------------------------
INSERT INTO people.person_roles (person_id, role_id)
SELECT p.id, r.id
FROM people.persons p
JOIN people.roles r ON r.tenant_id = p.tenant_id AND r.code = p.type::text
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 4. Anlık görüntü kolonları enum'dan rol koduna
-- ---------------------------------------------------------------------
-- Davet ve cevap, kişinin GÜNCEL rollerine değil, gönderim anında hangi rol için
-- gönderildiğine bakar. Bu kolonlar tek değerli kalıyor; böylece rapor birincil
-- anahtarları değişmiyor ve geçmiş veriler yeniden hesaplanmıyor.
-- Kurumun eklediği rol enum'a giremeyeceği için tip text'e genişliyor.
ALTER TABLE dist.invitations
  ALTER COLUMN person_type_snap TYPE text USING person_type_snap::text;

ALTER TABLE resp.responses
  ALTER COLUMN person_type TYPE text USING person_type::text;

ALTER TABLE report.agg_participation
  ALTER COLUMN person_type TYPE text USING person_type::text;

ALTER TABLE report.agg_question
  ALTER COLUMN person_type TYPE text USING person_type::text;

ALTER TABLE survey.templates
  ALTER COLUMN suggested_audience TYPE text USING suggested_audience::text;

-- Yönetici kapsamının kişi türü boyutu da rol koduna geçiyor.
-- Buradaki kodun gerçekten var olduğu uygulama katmanında doğrulanacak (planın 3. riski):
-- dizi elemanına yabancı anahtar konamıyor.
ALTER TABLE iam.role_assignments
  ALTER COLUMN person_types TYPE text[] USING person_types::text[];

COMMENT ON COLUMN iam.role_assignments.person_types IS
  'kapsamın kişi rolü boyutu (people.roles.code listesi); NULL = tüm roller';
