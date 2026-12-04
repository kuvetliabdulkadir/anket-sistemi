-- 068_action_dedup_per_wave.sql — Toplu/otomatik aksiyon tekilleştirme (065/067'yi tamamlar).
-- 065/067: aynı kural(+soru)+birim için AÇIK aksiyon varken yenisi açılmaz. Eksik: aksiyon TAMAMLANINCA aynı gönderimin
-- aynı düşük puanı zamanlayıcıda hemen yeni aksiyon açıyordu. Eklenen indeks: aynı gönderim için (state'e bakmadan) bir kez.
-- Yeni gönderimde puan hâlâ düşükse yeni aksiyon açılabilir. (act.action_state'te 'iptal' yok; kapanış = done.)
CREATE UNIQUE INDEX actions_rule_unit_wave_uq ON act.actions (rule_id, source_unit_id, wave_id, question_lineage_id)
  WHERE rule_id IS NOT NULL AND source_unit_id IS NOT NULL AND wave_id IS NOT NULL;
CREATE UNIQUE INDEX actions_auto_unit_wave_uq ON act.actions (source_unit_id, question_lineage_id, wave_id)
  WHERE auto_kind = 'unit_low' AND source_unit_id IS NOT NULL AND question_lineage_id IS NOT NULL AND wave_id IS NOT NULL;
