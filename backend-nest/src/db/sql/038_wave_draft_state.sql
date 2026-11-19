-- 038_wave_draft_state.sql — Faz 3 / Adım 3.1 (1/2): gönderime "taslak" durumu (K12).
-- Sihirbazda kaydedilip başlatılmamış gönderim. Ayrı dosya: ADD VALUE ile eklenen değer
-- aynı işlemde kullanılamaz; kısıtlar ve tetikleyici 039'da.
ALTER TYPE dist.wave_state ADD VALUE IF NOT EXISTS 'draft' BEFORE 'scheduled';
