-- 060_wave_email_override.sql — Gönderim (ve otomatik kural) bazında e-posta konusu / gövdesi.
-- Doluysa davet e-postasında şablon yerine bu metin kullanılır; Ayarlar'daki şablon değişmez.
-- İkisi birlikte dolu ya da birlikte boş olur (hatırlatma kurum varsayılan şablonuyla gider).

ALTER TABLE dist.waves
  ADD COLUMN email_subject text,
  ADD COLUMN email_body    text;
