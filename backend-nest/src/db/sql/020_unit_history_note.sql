-- 020_unit_history_note.sql — Faz 1 / Adım 11b: birim geçmişinde okunabilir not.
--
-- Neden: org.unit_history SCD2 olarak "bu birim şu tarihte şu addaydı, şu üstteydi"
-- sorusunu cevaplıyor, ama arayüz birim kartında insan okunur bir satır bekliyor
-- ("Taşındı: Üretim → Lojistik", "Pasife alındı"). İki değerli satırı karşılaştırıp
-- metni sonradan türetmek pasife alma/aktifleştirme gibi olayları hiç göstermiyordu;
-- bu yüzden olayın kendisi kaydedilir.
--
-- Böylece tablo iki işi birlikte yapar: SCD2 dilimleri (valid_from/valid_to) ve olay günlüğü.
ALTER TABLE org.unit_history
  ADD COLUMN note text;

COMMENT ON COLUMN org.unit_history.note IS 'olayın okunabilir özeti (arayüzdeki geçmiş satırı); NULL = eski kayıt';
