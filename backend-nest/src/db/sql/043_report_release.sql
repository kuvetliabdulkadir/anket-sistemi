-- 043_report_release.sql — Faz 4 / 4.1: rapor için cevap tarafı hazırlığı (plan K2, K3, K9, K11).
--
-- 1) Görünür parti (K2): anonim ankette rapor yalnız "görünür" cevapları sayar. Cevaplarda sıra
--    bilgisi olmadığı için (id rastgele, anonimde yalnız gün) "ilk N cevap" seçilemez; bunun yerine
--    eşik + k·adım sınırı aşıldığında bekleyen cevaplar topluca bir parti numarası alır.
--    NULL = bekliyor. İsimli cevap gönderildiği anda 0 alır (beklemez).
--    Anket kapanınca (K3) bekleyenlerin hepsi açılır. Partileri dağıtan kod: modules/reports (4.2).
-- 2) Bayi (K11): doldurma bugüne kadar dealer_unit_id yazmıyordu; eski cevaplar kişinin cevap
--    anındaki birim yolundan, en yakın bayi türündeki üst birimle doldurulur.
-- 3) Dışa aktarma kaydı (K9): dosya tarayıcıda üretilir; sunucu yalnız kim neyi aldı kaydını tutar.

-- 1) Görünür parti
ALTER TABLE resp.responses ADD COLUMN release_no int CHECK (release_no >= 0);
COMMENT ON COLUMN resp.responses.release_no IS
  'görünür parti: NULL = raporda henüz sayılmaz (anonim adım kuralı); isimlide 0';

-- Eski cevaplar: isimliler hemen görünür. Anonimler NULL kalır; ilk parti dağıtımı (4.2)
-- eşik ve adım kuralına göre onları da yerine koyar.
UPDATE resp.responses SET release_no = 0 WHERE privacy_mode = 'named';

-- Bekleyen cevapları bulmak (parti dağıtımı her cevapta ve zamanlayıcıda çalışır)
CREATE INDEX responses_pending_idx ON resp.responses (wave_id) WHERE release_no IS NULL AND NOT is_test;

-- 2) Bayi geriye doldurma: cevabın birim yolunu kapsayan en derin bayi birimi
UPDATE resp.responses r
   SET dealer_unit_id = (
         SELECT d.id
           FROM org.units d
           JOIN org.unit_types dt ON dt.id = d.type_id
          WHERE dt.is_dealer AND d.tenant_id = r.tenant_id AND r.unit_path <@ d.path
          ORDER BY nlevel(d.path) DESC
          LIMIT 1)
 WHERE r.dealer_unit_id IS NULL;

-- 3) Dışa aktarma kaydı
ALTER TABLE report.exports
  ADD COLUMN survey_id bigint REFERENCES survey.surveys(id),
  ADD COLUMN parts     text[] NOT NULL DEFAULT '{}',
  ADD COLUMN raw       boolean NOT NULL DEFAULT false;
-- Henüz satır yok (tablo hiç kullanılmadı); anket zorunlu hale getirilir
ALTER TABLE report.exports ALTER COLUMN survey_id SET NOT NULL;
ALTER TABLE report.exports
  ADD CONSTRAINT exports_state_check CHECK (state IN ('queued', 'running', 'ready', 'failed'));
CREATE INDEX exports_survey_idx ON report.exports (tenant_id, survey_id);
COMMENT ON COLUMN report.exports.raw IS 'yorumlar maskesiz mi (report.rawComments + gerekçe + step-up)';
