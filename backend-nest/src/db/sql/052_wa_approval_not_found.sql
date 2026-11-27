-- 052_wa_approval_not_found.sql — 27 Kasım: Meta'da bulunamayan şablon ayrı durum.
-- Sebep: şablon adı / dili WhatsApp Business hesabında yokken de "Reddedildi" yazıyordu; kullanıcı
-- Meta'nın reddettiğini sanıp yanıldı. Artık 'not_found' ("Meta'da bulunamadı"). Gönderim kuralı
-- değişmez: yalnız 'approved' şablonla WhatsApp gider, diğerlerinde SMS'e düşülür.
ALTER TABLE dist.message_templates DROP CONSTRAINT message_templates_wa_approval_check;
ALTER TABLE dist.message_templates
  ADD CONSTRAINT message_templates_wa_approval_check
  CHECK (wa_approval IN ('approved', 'pending', 'rejected', 'not_found'));
