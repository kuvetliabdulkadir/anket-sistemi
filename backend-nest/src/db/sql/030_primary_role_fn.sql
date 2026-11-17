-- 030_primary_role_fn.sql — "kişinin ilk rolü" tek yerde tanımlanır
--
-- people.persons.type kolonu düşecek (çoklu rol planı, son göç). Önce okumalar kolondan
-- çıkarılıyor; kolon henüz yerinde. "İlk rol" kuralı (sıra: roles.sort, sonra roles.code)
-- kod içinde birkaç yerde yeniden yazılmasın diye bir fonksiyonda duruyor: kural değişirse
-- tek yer değişir, iki yer ayrışamaz.
--
-- Rolü olmayan kişi için NULL döner. Bu, yalnız ham SQL ile açılmış kayıtlarda olabilir;
-- uçlardan ve içe aktarmadan açılan her kişi en az bir rolle gelir.
CREATE FUNCTION people.primary_role(p_person bigint)
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT r.code
    FROM people.person_roles pr
    JOIN people.roles r ON r.id = pr.role_id
   WHERE pr.person_id = p_person
   ORDER BY r.sort, r.code
   LIMIT 1
$$;
