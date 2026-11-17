-- 031_drop_person_type.sql — kişinin türü artık yalnız rollerinden gelir
--
-- 028 çoklu rolü getirdi ama people.persons.type kolonunu geçiş için bıraktı ("ilk rolün
-- kopyası"). 030 okumaları people.primary_role() fonksiyonuna taşıdı. Bu göç kolonu ve
-- people.person_type enum'ını düşürür; kişinin türü tek yerde, person_roles'ta durur.
--
-- GERİ ALMA YOK: kolonun değeri rollerden her zaman yeniden türetilebilir ama göçten önce
-- yedek alın (pg_dump). Göç aşağıdaki koşullardan biri bozuksa HİÇBİR ŞEY değiştirmeden durur.

-- 1) Rolsüz kişi varsa dur. Kolon düşünce bu kişinin türü bir daha bilinemez.
DO $$
DECLARE
  rolsuz bigint;
BEGIN
  SELECT count(*) INTO rolsuz
    FROM people.persons p
   WHERE NOT EXISTS (SELECT 1 FROM people.person_roles pr WHERE pr.person_id = p.id);

  IF rolsuz > 0 THEN
    RAISE EXCEPTION '031 durdu: % kişinin hiç rolü yok. Önce rol atayın (kolon düşünce türleri kaybolur).', rolsuz;
  END IF;
END $$;

-- 2) Kolon. Üzerindeki tablo kısıtı (CHECK ... type = 'customer') kolonla birlikte gider.
ALTER TABLE people.persons DROP COLUMN type;

-- 3) Enum. CASCADE YOK: başka bir yerde hâlâ kullanılıyorsa hata verip göçü geri alır.
DROP TYPE people.person_type;
