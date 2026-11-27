-- 053_multichannel_email.sql — 27 Kasım: e-postayla anket daveti + çok kanallı gönderim (1. adım: şema).
-- Plan: docs/E-posta Daveti ve Çok Kanallı Gönderim — Plan.md
--
-- 1) Kişi: e-posta izni (SMS izni gibi varsayılan AÇIK, kullanıcı kararı) ve e-postanın kör indeksi
--    (mesaj kuyruğunda alıcı = to_bidx, engel listesi). Kör indeks anahtarla hesaplanır: var olan
--    kişiler için `npm run db:backfill-email-bidx` bir kez çalıştırılır.
-- 2) Gönderim: kanal sırası (channel_order) + mod (send_mode). sequential = kişi başına tek mesaj,
--    sıradaki ilk uygun kanaldan; all = uygun her kanaldan (aynı link). Eski channel_policy buraya
--    taşınır; kod yeni alanlara geçince (2. adım) ayrı göçle kaldırılır.
-- 3) Gönderim: kanal başına davet şablonu (SMS şablonu bugünkü invite_template_id).
-- 4) Şablon: e-posta konusu.

-- 1)
ALTER TABLE people.persons
  ADD COLUMN email_ok   boolean NOT NULL DEFAULT true,
  ADD COLUMN email_bidx bytea;
CREATE INDEX persons_email_bidx_idx ON people.persons (tenant_id, email_bidx) WHERE email_bidx IS NOT NULL;
COMMENT ON COLUMN people.persons.email_ok IS 'e-postayla anket daveti alabilir mi; "abonelikten çık" kapatır';
COMMENT ON COLUMN people.persons.email_bidx IS 'küçük harfli e-postanın kör indeksi (HMAC, anahtar etiketi email-bidx)';
-- Kimliksizleştirilen kişide e-posta izi kalmaz (013'teki purge_person da temizler)
ALTER TABLE people.persons
  ADD CONSTRAINT persons_purged_email_bidx_check CHECK (purged_at IS NULL OR email_bidx IS NULL);

CREATE OR REPLACE FUNCTION people.purge_person(p_id bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM people.persons WHERE id = p_id AND status = 'passive' AND purged_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Yalnız pasif ve henüz temizlenmemiş kişi temizlenebilir (id=%)', p_id;
  END IF;
  UPDATE people.persons
     SET first_name = 'Silinmiş', last_name = 'kişi #' || p_id,
         phone_enc = NULL, phone_bidx = NULL, phone_last4 = NULL,
         email_enc = NULL, email_bidx = NULL, external_ref = NULL,
         sms_ok = false, wa_ok = false, email_ok = false,
         purged_at = now(), updated_at = now()
   WHERE id = p_id;
  DELETE FROM people.group_members WHERE person_id = p_id;
  UPDATE people.import_rows SET raw = '{}'::jsonb WHERE person_id = p_id;
  DELETE FROM resp.drafts d USING dist.invitations i
   WHERE d.invitation_id = i.id AND i.person_id = p_id;
END $$;

-- 2) + 3)
-- Kısıtta alt sorgu kullanılamıyor: dizinin tekrarsız olduğunu bu fonksiyon söyler.
CREATE FUNCTION dist.tekrarsiz(d text[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS
  $$ SELECT cardinality(d) = (SELECT count(DISTINCT x) FROM unnest(d) AS x) $$;

ALTER TABLE dist.waves
  ADD COLUMN channel_order      text[] NOT NULL DEFAULT '{sms}',
  ADD COLUMN send_mode          text   NOT NULL DEFAULT 'sequential',
  ADD COLUMN wa_template_id     bigint REFERENCES dist.message_templates(id),
  ADD COLUMN email_template_id  bigint REFERENCES dist.message_templates(id),
  ADD CONSTRAINT waves_send_mode_check CHECK (send_mode IN ('sequential', 'all')),
  ADD CONSTRAINT waves_channel_order_check CHECK (
    cardinality(channel_order) BETWEEN 1 AND 3
    AND channel_order <@ ARRAY['sms', 'whatsapp', 'email']::text[]
    AND dist.tekrarsiz(channel_order)
  );

UPDATE dist.waves SET channel_order = CASE channel_policy
    WHEN 'whatsapp' THEN '{whatsapp}'::text[]
    WHEN 'whatsapp_sms_fallback' THEN '{whatsapp,sms}'::text[]
    ELSE '{sms}'::text[] END;

COMMENT ON COLUMN dist.waves.channel_order IS 'denenecek kanallar, sırayla (sms / whatsapp / email)';
COMMENT ON COLUMN dist.waves.send_mode IS 'sequential: kişi başına tek mesaj, sıradaki uygun kanal · all: uygun her kanal';

-- 4)
ALTER TABLE dist.message_templates ADD COLUMN subject text;
ALTER TABLE dist.message_templates
  ADD CONSTRAINT message_templates_subject_check CHECK (
    subject IS NULL OR (channel = 'email' AND length(subject) BETWEEN 1 AND 200));
COMMENT ON COLUMN dist.message_templates.subject IS 'yalnız e-posta şablonunda: konu satırı';
