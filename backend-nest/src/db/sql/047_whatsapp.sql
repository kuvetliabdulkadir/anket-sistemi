-- 047_whatsapp.sql — Faz 5 / 5.9a: WhatsApp altyapısı (plan K5).
--
-- Kanal kişi başına kuyruğa eklerken seçilir (5.9b): gönderim kuralı + WhatsApp açık mı +
-- kişide wa_ok + onaylı WhatsApp şablonu. Burada yalnız şema: izinli değerler, şablon dili,
-- süreli engel (WhatsApp'ta olmayan numara 90 gün hatırlanır, sonra yeniden denenir).

-- Gönderim kuralı: yalnız SMS / yalnız WhatsApp / önce WhatsApp olmazsa SMS
ALTER TABLE dist.waves
  ADD CONSTRAINT waves_channel_policy_check
  CHECK (channel_policy IN ('sms', 'whatsapp', 'whatsapp_sms_fallback'));

-- Meta şablon onay durumu (NULL = WhatsApp şablonu değil / bağlanmadı)
ALTER TABLE dist.message_templates
  ADD CONSTRAINT message_templates_wa_approval_check
  CHECK (wa_approval IN ('approved', 'pending', 'rejected'));

-- Meta mesajda şablonun dil kodunu ister (tr, en_US …)
ALTER TABLE dist.message_templates
  ADD COLUMN wa_lang text NOT NULL DEFAULT 'tr'
  CHECK (wa_lang ~ '^[a-z]{2}(_[A-Z]{2})?$');
COMMENT ON COLUMN dist.message_templates.wa_lang IS 'WhatsApp şablon dili (Meta kodu), 047';

-- Süreli engel: NULL = kalıcı (geçersiz numara, ret); dolu = o ana dek (not_on_whatsapp, 90 gün)
ALTER TABLE dist.suppressions ADD COLUMN expires_at timestamptz;
COMMENT ON COLUMN dist.suppressions.expires_at IS
  'engelin bittiği an; NULL = kalıcı. not_on_whatsapp 90 gün tutulur (047)';
