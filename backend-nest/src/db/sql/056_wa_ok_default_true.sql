-- 056_wa_ok_default_true.sql — 28 Kasım: yeni kişide WhatsApp izni de varsayılan AÇIK (SMS ve e-posta gibi).
-- Mevcut kişilerin izinlerine dokunulmaz; yalnız bundan sonra eklenenler etkilenir.
ALTER TABLE people.persons ALTER COLUMN wa_ok SET DEFAULT true;
