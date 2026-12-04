-- 065_report_trigger.sql — Toplu rapor tetikleyicisi (plan 4): birim puanı eşiğin altına düşünce aksiyon açılır.
-- Koşul (action_rules.condition jsonb) yeni türle genişler: {kind:'report_low_score', threshold, minN, lineage}.
-- Aynı kural ve birim için AÇIK aksiyon varken yenisi açılmaz (kısmi tekil indeks).
ALTER TABLE act.actions
  ADD COLUMN source_unit_id bigint REFERENCES org.units(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX actions_rule_unit_open_uq ON act.actions (rule_id, source_unit_id)
  WHERE rule_id IS NOT NULL AND source_unit_id IS NOT NULL AND state <> 'done';
