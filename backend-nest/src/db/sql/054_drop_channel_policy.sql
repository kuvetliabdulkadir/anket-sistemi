-- 054_drop_channel_policy.sql — 27 Kasım: eski kanal kuralı kaldırıldı (çok kanallı 2. adım).
-- Yerini 053'teki channel_order (sıra) + send_mode (sequential / all) aldı; değerler 053'te taşındı.
-- Kod artık yalnız yeni alanları okuyor (lib/channel-choice.ts, lib/queue-sql.ts).
ALTER TABLE dist.waves DROP CONSTRAINT waves_channel_policy_check;
ALTER TABLE dist.waves DROP COLUMN channel_policy;
