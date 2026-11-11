-- 022_group_fields.sql — Faz 1 / Adım 13 (Gruplar): modülün ihtiyaç duyduğu tek alan.
--
-- people.groups tablosu 005_people.sql'de kuruldu; API sözleşmesinde
-- (frontend/packages/api/src/groups.ts) olup tabloda eksik tek alan "description".
-- Kural (rule) ve üyeler (people.group_members) için şema değişikliği GEREKMEZ:
--   * Sözleşmedeki rules dizisi, var olan rule jsonb kolonunda {"all": [...]} olarak saklanır.
--     "all" anahtarı bugünkü "koşullar VE ile bağlanır" davranışını açıkça yazar; ileride
--     VEYA gerekirse {"any": [...]} eklenir ve eski kayıtlar olduğu gibi çalışmaya devam eder.
--   * Kuraldaki üç alanın karşılığı da hazır: unit -> people.unit_assignments.unit_id,
--     type -> people.persons.person_type, source -> people.persons.source (021 göçü).
--   * unit koşulunun değeri birim KİMLİĞİ olarak saklanır, adı değil; birim yeniden
--     adlandırılınca kural bozulmaz.

-- ---------------------------------------------------------------------
-- Grup açıklaması
-- ---------------------------------------------------------------------
-- Çekmecedeki "Açıklama" alanı. Zorunlu değil; boş bırakılırsa '' yazılır, böylece
-- okuyan kod NULL ile boş metni ayırmak zorunda kalmaz.
--
-- NOT: Açıklamayı rule jsonb içine koymak mümkün değildi; tablodaki
-- CHECK (is_dynamic = (rule IS NOT NULL)) statik grupta rule'ü NULL olmaya zorluyor.
ALTER TABLE people.groups
  ADD COLUMN description text NOT NULL DEFAULT '';

COMMENT ON COLUMN people.groups.description IS
  'grup çekmecesindeki açıklama; zorunlu değil, boşsa '''' tutulur';

COMMENT ON COLUMN people.groups.rule IS
  'dinamik grup kuralı: {"all": [{"field":"unit|type|source","op":"under|eq|neq","value":"..."}]}; statik grupta NULL';
