-- 069_action_open_index_cancelled.sql — İptal edilen aksiyon, sonraki gönderimde yeni aksiyonu engellemesin.
-- 065/067 "açık aksiyon" indeksleri yalnız 'done'u dışarıda bırakıyordu; 048'de eklenen 'cancelled' de kapalı sayılır.
-- (068'deki "iptal yok" notu yanlıştı.)
DROP INDEX IF EXISTS act.actions_rule_unit_open_uq;
CREATE UNIQUE INDEX actions_rule_unit_open_uq ON act.actions (rule_id, source_unit_id)
  WHERE rule_id IS NOT NULL AND source_unit_id IS NOT NULL AND state NOT IN ('done', 'cancelled');

DROP INDEX IF EXISTS act.actions_auto_unit_open_uq;
CREATE UNIQUE INDEX actions_auto_unit_open_uq ON act.actions (source_unit_id, question_lineage_id)
  WHERE auto_kind = 'unit_low' AND source_unit_id IS NOT NULL AND question_lineage_id IS NOT NULL
    AND state NOT IN ('done', 'cancelled');
