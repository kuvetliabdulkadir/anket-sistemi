-- 046_delivery_report.sql — Faz 5 / 5.5: iletildi raporu (plan K3).
--
-- Sunucu sağlayıcıya sorar (webhook yok): zamanlayıcı, son 48 saatte gönderilmiş ve sonucu
-- belli olmayan mesajların raporunu en çok 5 dakikada bir çeker. Son sorgu zamanı burada.
-- Sonuç: dist.messages.state (delivered / failed) + dist.message_events satırı (007) +
-- davetin delivery_state'i (Gönderimler ekranındaki "İletildi").
-- Yalnız gerçek sağlayıcıyla giden mesajlar sorulur (channel_account_id dolu; sahte sürücüde NULL).

ALTER TABLE dist.messages ADD COLUMN report_checked_at timestamptz;
COMMENT ON COLUMN dist.messages.report_checked_at IS
  'iletildi raporunun son sorulduğu an (5.5); NULL = hiç sorulmadı';

-- Sorulacaklar: gönderilmiş, sonucu belli değil, gerçek hesapla
CREATE INDEX messages_report_due_idx ON dist.messages (report_checked_at NULLS FIRST, sent_at)
  WHERE state = 'sent' AND channel_account_id IS NOT NULL;
