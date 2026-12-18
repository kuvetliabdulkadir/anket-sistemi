-- 090_report_tag_key.sql — Rapor etiketinde Türkçe karakter ve büyük/küçük harf farkı yok sayılır:
-- "bagımlılık", "Bağımlılık", "BAĞIMLILIK" ve "Bağimlilik" aynı etikettir (tek anahtar: bagimlilik).
-- Anahtar addan türer (yazılmaz); kural text.ts fold() ile aynı. Büyük Türkçe harfler de ayrıca eşlenir:
-- veritabanı "C" sıralamasındaysa lower() yalnız ASCII harfleri küçültür.
-- Eski indeks yalnız lower(name) idi; Türkçe karakter farkını yakalamıyordu.

-- Mevcut etiketlerde bu kurala göre çakışan varsa göç durur ve hangileri olduğunu söyler.
-- Çözüm: Ayarlar → Rapor etiketleri'nde birini yeniden adlandırın, sonra göçü yeniden çalıştırın.
DO $$
DECLARE
  cakisan text;
BEGIN
  SELECT string_agg(adlar, '; ') INTO cakisan
    FROM (SELECT tenant_id, string_agg(name, ' = ' ORDER BY id) AS adlar
            FROM survey.report_tags
           GROUP BY tenant_id, translate(lower(name), 'çğıöşüİÇĞÖŞÜ̇', 'cgiosuicgosu')
          HAVING count(*) > 1) x;
  IF cakisan IS NOT NULL THEN
    RAISE EXCEPTION 'Aynı sayılan rapor etiketleri var: %', cakisan
      USING HINT = 'Ayarlar → Rapor etiketleri ekranında birini yeniden adlandırıp göçü tekrar çalıştırın.';
  END IF;
END $$;

ALTER TABLE survey.report_tags
  ADD COLUMN name_key text GENERATED ALWAYS AS (translate(lower(name), 'çğıöşüİÇĞÖŞÜ̇', 'cgiosuicgosu')) STORED;

DROP INDEX survey.report_tags_name_uq;
CREATE UNIQUE INDEX report_tags_name_key_uq ON survey.report_tags (tenant_id, name_key);
