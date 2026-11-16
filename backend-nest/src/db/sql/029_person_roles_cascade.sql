-- 029_person_roles_cascade.sql — 028'in açıkta bıraktığı yan etki
--
-- 028 her kişiye bir rol bağladı. Rol bağı kişiye düz yabancı anahtarla bağlıydı, yani
-- kişi silen her yol "person_roles üzerinde kısıt ihlali" ile duruyordu. Bu yalnız
-- testlerin temizlik adımını değil, saklama süresi dolunca kişiyi KALICI silen temizleme
-- işini de kilitlerdi (people.purge_person kimliksizleştirir ama süre sonunda satır da
-- silinir).
--
-- Doğru davranış açık: rol bağı kişinin bir parçası, kişi gidince o da gider. Geçmişi
-- taşıyan taraf cevap ve davet anlık görüntüleri, onlar rol KODUNU metin olarak tutuyor
-- ve bu silmeden etkilenmiyor.
--
-- Not: 028 uygulanmış bir dosya, değiştirilmiyor; kısıt burada yeniden kuruluyor.
ALTER TABLE people.person_roles
  DROP CONSTRAINT person_roles_person_id_fkey;

ALTER TABLE people.person_roles
  ADD CONSTRAINT person_roles_person_id_fkey
  FOREIGN KEY (person_id) REFERENCES people.persons(id) ON DELETE CASCADE;
