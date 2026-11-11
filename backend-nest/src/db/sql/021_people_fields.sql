-- 021_people_fields.sql — Faz 1 / Adım 12 (Kişiler): modülün ihtiyaç duyduğu alanlar.
--
-- Dört iş bir arada:
--   1. persons.source       — kaydın nereden geldiği (liste süzgeci + "kilitli kayıt" kuralı)
--   2. persons.dealer_unit_id DÜŞER — hiç dolmayacak kolon
--   3. persons.user_id      — panele giren kullanıcı ile anket alan kişi arasındaki bağ
--   4. people.person_history — kişi kartındaki "Geçmiş" sekmesi
--
-- Portal kaldırıldığı için (bkz. 014_remove_portal.sql) kaynak listesinde 'portal' YOK.

-- ---------------------------------------------------------------------
-- 1. Kaydın kaynağı
-- ---------------------------------------------------------------------
-- Arayüz bu değere iki yerde bakıyor: süzgeç ve "kilitli kayıt" kuralı. Entegrasyondan gelen
-- kişinin kimlik alanları panelden değiştirilemez, kaynağında düzeltilir.
CREATE TYPE people.person_source AS ENUM ('manual','excel','integration');

ALTER TABLE people.persons
  ADD COLUMN source people.person_source NOT NULL DEFAULT 'manual';

COMMENT ON COLUMN people.persons.source IS
  'kaydın kaynağı; integration = kimlik alanları panelden düzenlenemez';

-- ---------------------------------------------------------------------
-- 2. dealer_unit_id düşüyor
-- ---------------------------------------------------------------------
-- Müşteri zaten bayi biriminin ALTINDA duruyor (unit_id = bayi birimi, org.unit_types.is_dealer
-- true). Ayrı bir bayi alanı ne arayüzde ne de API sözleşmesinde var, yani kolon her satırda
-- NULL kalırdı. Kolonla birlikte onu kullanan CHECK kısıtı da kendiliğinden düşer.
--
-- resp.responses.dealer_unit_id KALIYOR: orası cevap anındaki bayiyi donduruyor (rapor kırılımı)
-- ve cevap yazılırken kişinin biriminden doldurulur.
ALTER TABLE people.persons
  DROP COLUMN dealer_unit_id;

-- ---------------------------------------------------------------------
-- 3. Kullanıcı ↔ kişi bağı
-- ---------------------------------------------------------------------
-- "Bekleyen Anketlerim" ekranı ve menüdeki sayı rozeti (Me.pendingCount), panele giren
-- kullanıcının hangi kişi kaydı olduğunu bilmeyi gerektiriyor. Eskiden bu bağ portal kimliği
-- üzerinden kuruluyordu; portal kalkınca ortada kaldı, bu kolon onun yerini alıyor.
-- Bu adımda arayüze açılmaz, yalnız şema hazırlanır.
ALTER TABLE people.persons
  ADD COLUMN user_id bigint UNIQUE REFERENCES iam.users(id);

COMMENT ON COLUMN people.persons.user_id IS
  'bu kişinin panel kullanıcısı; NULL = panele girmiyor (Bekleyen Anketlerim bağı)';

-- ---------------------------------------------------------------------
-- 4. Kişi geçmişi
-- ---------------------------------------------------------------------
-- Kişi kartındaki "Geçmiş" sekmesi: ad değişti mi, hangi birimden geldi, ne zaman pasife alındı.
-- Denetim günlüğünden (audit.log) türetmek yerine ayrı tablo: orası kiracı genelinde hash
-- zincirli bir kayıt, tek kişiyi sorgulamak için elverişli değil.
--
-- field İngilizce bir koddur (first_name, phone, unit ...), ekrandaki Türkçe etiket API
-- katmanında üretilir; böylece etiket değişince geçmiş kayıtları yeniden yazılmaz.
-- KVKK: telefon değişikliğinde MASKELİ değer yazılır ("•••• 1234"), açık numara geçmişte durmaz.
CREATE TABLE people.person_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  person_id   bigint NOT NULL REFERENCES people.persons(id),
  changed_at  timestamptz NOT NULL DEFAULT now(),
  changed_by  bigint REFERENCES iam.users(id),   -- NULL = sistem (Excel aktarımı, entegrasyon)
  field       text NOT NULL,                     -- first_name, last_name, phone, external_ref, unit, status, record
  old_value   text,
  new_value   text,
  reason      text                               -- ad/soyad değişikliğinde zorunlu gerekçe
);

CREATE INDEX person_history_person_idx
  ON people.person_history (person_id, changed_at DESC);

COMMENT ON TABLE people.person_history IS
  'kişi kartındaki Geçmiş sekmesi; telefon alanında maskeli değer tutulur';
