-- 085_rule_anonymous_survey.sql — K12: otomatik gönderim her zaman isimli olduğu için anonim
-- ankete bağlı kural çalışmaz. Olay gelince kural atlanır (anonymous_survey), duraklatılır ve
-- sahibine zil düşer (rule_paused). Bugün anonim ankete bağlı aktif kurallar burada duraklatılır.

ALTER TABLE dist.automation_runs DROP CONSTRAINT automation_runs_skip_reason_check;
ALTER TABLE dist.automation_runs ADD CONSTRAINT automation_runs_skip_reason_check
  CHECK (skip_reason IN ('frequency', 'no_phone', 'no_consent', 'filter', 'paused', 'recent',
                         'anonymous_survey'));

ALTER TABLE sys.notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE sys.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('dispatch_done', 'results_open', 'action_assigned', 'action_overdue',
                  'recurrence_skipped', 'recurrence_paused', 'rule_paused'));

-- Yayındaki son sürümü anonim (ya da gizliliği yazılmamış) olan ankete bağlı aktif kurallar
UPDATE dist.automation_rules k SET status = 'paused'
 WHERE k.status = 'active'
   AND COALESCE((SELECT COALESCE(v.definition->'settings'->>'privacy', 'anonymous')
                   FROM survey.versions v
                  WHERE v.survey_id = k.survey_id AND v.state = 'published'
                  ORDER BY v.no DESC LIMIT 1), 'named') <> 'named';
