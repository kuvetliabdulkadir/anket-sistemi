-- 067_auto_actions.sql — Kuralsız otomatik aksiyon (kurum ayarı 'actions.auto'): sistem varsayılanla aksiyon açar.
-- source 'auto' eklenir; auto_kind hangi varsayılandan açıldığını söyler. Tekilleştirme:
--   tek cevap: aynı davetten aynı tür için bir aksiyon · toplu: aynı birim+soru için AÇIK aksiyon varken yenisi yok.
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'act.actions'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%manual%rule%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE act.actions DROP CONSTRAINT %I', c); END IF;
END $$;
ALTER TABLE act.actions
  ADD CONSTRAINT actions_source_check CHECK (source IN ('manual', 'rule', 'auto')),
  ADD COLUMN auto_kind text CHECK (auto_kind IN ('low_score', 'follow_up', 'unit_low'));
CREATE UNIQUE INDEX actions_auto_invitation_uq ON act.actions (source_invitation_id, auto_kind)
  WHERE auto_kind IN ('low_score', 'follow_up') AND source_invitation_id IS NOT NULL;
CREATE UNIQUE INDEX actions_auto_unit_open_uq ON act.actions (source_unit_id, question_lineage_id)
  WHERE auto_kind = 'unit_low' AND source_unit_id IS NOT NULL AND question_lineage_id IS NOT NULL AND state <> 'done';
