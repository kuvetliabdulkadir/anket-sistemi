-- 051_wave_wizard_state.sql — 27 Kasım: planlı gönderim de sihirbaz durumunu saklar.
-- Sebep: planlı gönderim iptal edilince (taslağa döner) sihirbaz yalnız anket + adla açılıyordu;
-- kullanıcı kitleyi, kanalı, metni baştan girmek zorunda kalıyordu. Artık "Planla/Başlat" anında
-- sihirbaz durumu da yazılır; iptal → taslak sihirbazı tam dolu açar.
-- Durum sunucuda yorumlanmaz (kitle zaten audience_def'te); başlamış gönderimde okunmaz.
ALTER TABLE dist.waves DROP CONSTRAINT waves_wizard_state_check;

COMMENT ON COLUMN dist.waves.wizard_state IS
  'Sihirbazın ekran durumu: taslakta kaldığı yer; planlıda iptal edilirse taslak bununla açılır.';
