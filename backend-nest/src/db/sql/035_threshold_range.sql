-- 035_threshold_range.sql — anonim sonuç eşiğinin üst sınırı kalkıyor.
-- Karar (18 Kasım 2026): en az 5, üstünü anketi hazırlayan seçer. 1000 yalnız teknik tavan;
-- uygulamadaki karşılığı common/privacy-limits.ts (ESIK_EN_AZ, ESIK_TAVANI).
ALTER TABLE dist.waves DROP CONSTRAINT waves_min_group_check;
ALTER TABLE dist.waves ADD CONSTRAINT waves_min_group_check CHECK (min_group BETWEEN 5 AND 1000);
