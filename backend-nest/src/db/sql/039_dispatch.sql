-- 039_dispatch.sql — Faz 3 / Adım 3.1 (2/2): gönderim sözleşmesinin şemada eksikleri.
-- Kararlar: docs/Faz 3 Planı — Gönderim ve Doldurma.md (K3, K4, K6, K12).

-- 1) Gönderim (dalga): taslak, anket bağı, mesaj metni, cihaz ayarı, durdurma zamanı.
--    Taslakta anket henüz yayında olmayabilir → sürüm yerine anket tutulur; sürüm başlatınca yazılır.
ALTER TABLE dist.waves
  ADD COLUMN survey_id     bigint REFERENCES survey.surveys(id),
  ADD COLUMN wizard_state  jsonb,                 -- yalnız taslak: sihirbazın kaldığı yer
  ADD COLUMN sms_text      text,                  -- özel davet metni; NULL = şablon
  ADD COLUMN single_device boolean NOT NULL DEFAULT true,  -- aynı anda tek sekme/cihaz (kira)
  ADD COLUMN stopped_at    timestamptz,
  ADD COLUMN updated_at    timestamptz NOT NULL DEFAULT now();

UPDATE dist.waves w SET survey_id = v.survey_id FROM survey.versions v WHERE v.id = w.version_id;
ALTER TABLE dist.waves ALTER COLUMN survey_id SET NOT NULL;

-- Taslakta sürüm, tarih ve kitle boş olabilir; başlatılmış gönderimde zorunlu.
ALTER TABLE dist.waves
  ALTER COLUMN version_id DROP NOT NULL,
  ALTER COLUMN opens_at DROP NOT NULL,
  ALTER COLUMN closes_at DROP NOT NULL,
  ALTER COLUMN audience_def SET DEFAULT '{}'::jsonb,
  ADD CONSTRAINT waves_draft_fields_check CHECK (
    state = 'draft' OR (version_id IS NOT NULL AND opens_at IS NOT NULL AND closes_at IS NOT NULL)),
  ADD CONSTRAINT waves_wizard_state_check CHECK (state = 'draft' OR wizard_state IS NULL),
  ADD CONSTRAINT waves_stopped_check CHECK ((state = 'stopped') = (stopped_at IS NOT NULL)),
  ADD CONSTRAINT waves_takeover_check CHECK (takeover_policy IN ('otp', 'none'));

CREATE INDEX waves_survey_idx ON dist.waves (survey_id);
CREATE INDEX waves_owner_idx ON dist.waves (created_by, state);
-- Zamanlayıcı: başlaması ya da kapanması gelen gönderimler
CREATE INDEX waves_due_idx ON dist.waves (opens_at, closes_at) WHERE state IN ('scheduled', 'sending');

-- Gizlilik modu taslakta da değişebilir (önceden yalnız planlıda).
CREATE OR REPLACE FUNCTION dist.lock_privacy_mode() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.privacy_mode <> OLD.privacy_mode AND OLD.state NOT IN ('draft', 'scheduled') THEN
    RAISE EXCEPTION 'Gönderim başladıktan sonra gizlilik modu değiştirilemez';
  END IF;
  RETURN NEW;
END $$;

-- 2) Hatırlatma geçmişi (K6). Planlananlar kayıt değil, startAt + n·gün ile hesaplanır.
CREATE TABLE dist.wave_reminders (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wave_id      bigint NOT NULL REFERENCES dist.waves(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('auto', 'manual')),  -- manual = "Şimdi hatırlat"
  recipient_ct int NOT NULL CHECK (recipient_ct >= 0),
  sent_at      timestamptz NOT NULL DEFAULT now(),
  sent_by      bigint REFERENCES iam.users(id)                      -- yalnız manual
);
CREATE INDEX wave_reminders_wave_idx ON dist.wave_reminders (wave_id, sent_at);

-- 3) Mesaj kuyruğu: dist.messages aynı zamanda iş kuyruğudur (state = queued).
--    Metin ve link saklanmaz; işleyici gönderim anında üretir.
ALTER TABLE dist.messages
  ALTER COLUMN invitation_id DROP NOT NULL,
  ALTER COLUMN channel_account_id DROP NOT NULL,   -- NULL = sahte sürücü (sağlayıcı yok, K2)
  ADD COLUMN user_id         bigint REFERENCES iam.users(id),  -- yalnız test mesajı: panel kullanıcısı (K3)
  ADD COLUMN retry_of        bigint REFERENCES dist.messages(id),  -- "Tekrar dene" ile açılan mesaj
  ADD COLUMN attempts        smallint NOT NULL DEFAULT 0,
  ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN sent_at         timestamptz,
  ADD CONSTRAINT messages_target_check CHECK (
    (kind = 'test') = (invitation_id IS NULL) AND (kind = 'test') = (user_id IS NOT NULL));

CREATE INDEX messages_queue_idx ON dist.messages (next_attempt_at) WHERE state = 'queued';
CREATE UNIQUE INDEX messages_retry_uq ON dist.messages (retry_of) WHERE retry_of IS NOT NULL;

COMMENT ON COLUMN dist.messages.error_reason IS
  'invalid_number / operator_rejected / no_consent / no_phone / not_on_whatsapp';

-- 4) Panel kullanıcısının telefonu: yalnız test SMS'i için (K3). Şifreli, son 4 hane açık.
ALTER TABLE iam.users
  ADD COLUMN phone_enc   bytea,
  ADD COLUMN phone_last4 char(4),
  ADD CONSTRAINT users_phone_pair_check CHECK ((phone_enc IS NULL) = (phone_last4 IS NULL)),
  ADD CONSTRAINT users_purged_phone_check CHECK (purged_at IS NULL OR phone_enc IS NULL);

-- Kimliksizleştirme telefonu da siler (014'teki sürüm + telefon).
CREATE OR REPLACE FUNCTION iam.purge_user(p_id bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM iam.users WHERE id = p_id AND status = 'passive' AND purged_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Yalnız pasif ve henüz temizlenmemiş kullanıcı temizlenebilir (id=%)', p_id;
  END IF;
  UPDATE iam.users
     SET name = 'Silinmiş kullanıcı #' || p_id, email = NULL, password = NULL,
         must_change_password = false, password_changed_at = NULL,
         failed_login_count = 0, locked_until = NULL,
         is_super_admin = false, phone_enc = NULL, phone_last4 = NULL, purged_at = now()
   WHERE id = p_id;
  DELETE FROM iam.role_assignments WHERE user_id = p_id;
  DELETE FROM iam.special_grants WHERE user_id = p_id;
END $$;

-- 5) Eski yorum düzeltmesi: anonimde de saat tutulur (015), kişi bazında gösterilmez (K5).
COMMENT ON COLUMN dist.invitations.opened_at IS 'ilk açılış; anonimde de tutulur (015), kişi bazında hiçbir uçta gösterilmez';
COMMENT ON COLUMN dist.invitations.started_at IS 'ilk cevap; anonimde de tutulur (015), kişi bazında hiçbir uçta gösterilmez';
