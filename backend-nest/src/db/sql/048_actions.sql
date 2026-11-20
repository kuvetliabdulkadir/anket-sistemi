-- 048_actions.sql — Faz 6 / 6.1: aksiyon takibi şemasını kullanıma hazırlar (plan G1–G7).
--
-- 010_act.sql tabloları kuruldu ama hiç kullanılmadı (veri yok). Burada:
--   - "İptal" durumu (silme yok; geçmiş ve denetim izi korunur, G1)
--   - anket bağı (gönderimsiz "tüm gönderimler" raporundan açılabilsin, G2)
--   - gecikme e-postası günde bir (G7), son değişiklik zamanı, iptal sebebi
--   - indeksler ve tutarlılık kontrolleri

ALTER TYPE act.action_state ADD VALUE IF NOT EXISTS 'cancelled';

ALTER TABLE act.actions
  ADD COLUMN survey_id           bigint REFERENCES survey.surveys(id),
  ADD COLUMN updated_at          timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN cancel_reason       text,
  ADD COLUMN overdue_notified_on date,
  ADD CONSTRAINT actions_title_len CHECK (length(title) BETWEEN 1 AND 200),
  ADD CONSTRAINT actions_desc_len  CHECK (description IS NULL OR length(description) <= 4000),
  -- Başlangıç / sonuç puanı nesne olmalı: {metric, score, n, waveId, at}
  ADD CONSTRAINT actions_baseline_obj CHECK (baseline IS NULL OR jsonb_typeof(baseline) = 'object'),
  ADD CONSTRAINT actions_outcome_obj  CHECK (outcome  IS NULL OR jsonb_typeof(outcome)  = 'object'),
  -- Tamamlanma zamanı yalnız tamamlanmış işte (yeniden açılınca silinir)
  ADD CONSTRAINT actions_done_at CHECK ((state = 'done') = (done_at IS NOT NULL));

COMMENT ON COLUMN act.actions.survey_id IS 'ilgili anket (gönderim yoksa da), 048';
COMMENT ON COLUMN act.actions.cancel_reason IS 'iptal sebebi (durum cancelled iken zorunlu, serviste)';
COMMENT ON COLUMN act.actions.overdue_notified_on IS 'son gecikme e-postasının günü: aynı gün ikinci posta yok (048)';
COMMENT ON COLUMN act.actions.baseline IS 'başlangıç puanı {metric, score, n, waveId, at}; eşik altı → NULL';
COMMENT ON COLUMN act.actions.outcome IS 'sonuç puanı: takip gönderimi bitince sabitlenir (okurken yazılır)';

CREATE INDEX actions_tenant_state_idx ON act.actions (tenant_id, state);
CREATE INDEX actions_owner_idx        ON act.actions (owner_id);
CREATE INDEX actions_unit_idx         ON act.actions (unit_id) WHERE unit_id IS NOT NULL;
CREATE INDEX actions_survey_idx       ON act.actions (survey_id) WHERE survey_id IS NOT NULL;
-- Gecikme taraması (zamanlayıcı): son tarihi olan açık işler
CREATE INDEX actions_due_idx          ON act.actions (due_on) WHERE due_on IS NOT NULL;
CREATE INDEX followers_user_idx       ON act.followers (user_id);
CREATE INDEX updates_action_idx       ON act.updates (action_id, created_at);

ALTER TABLE act.updates
  ADD CONSTRAINT updates_note_len CHECK (note IS NULL OR length(note) <= 4000),
  ADD CONSTRAINT updates_not_empty CHECK (note IS NOT NULL OR changes IS NOT NULL);
