-- 088_rule_pause_reason.sql — Kural neden, kim tarafından, ne zaman duraklatıldı.
-- pause_reason: manual (kullanıcı) · permission (sahip yetkisini/anket sahipliğini kaybetti, sistem)
--               · anonymous (eski K12 kuralı: anonim ankete bağlıydı; artık yazılmaz, eski kayıtlar için)
-- paused_by NULL = sistem. Anonim ankete otomatik gönderim bu sürümden itibaren serbest.

ALTER TABLE dist.automation_rules
  ADD COLUMN pause_reason text CHECK (pause_reason IN ('manual', 'permission', 'anonymous')),
  ADD COLUMN paused_by bigint REFERENCES iam.users(id),
  ADD COLUMN paused_at timestamptz;

-- Eski duraklatmaları geriye doğru doldur: en son iz hangisiyse o sayılır.
-- Elle: denetim kaydındaki son automation.pause; anonim: son anonymous_survey atlaması.
WITH elle AS (
  SELECT DISTINCT ON (l.subject_id) l.subject_id::bigint AS id, l.actor_id, l.created_at
    FROM audit.log l
   WHERE l.action = 'automation.pause' AND l.subject_type = 'automation' AND l.subject_id ~ '^\d{1,18}$'
   ORDER BY l.subject_id, l.created_at DESC
), anonim AS (
  SELECT r.rule_id AS id, max(r.created_at) AS created_at
    FROM dist.automation_runs r WHERE r.skip_reason = 'anonymous_survey'
   GROUP BY r.rule_id
)
UPDATE dist.automation_rules k
   SET pause_reason = CASE WHEN e.created_at IS NOT NULL AND (a.created_at IS NULL OR e.created_at >= a.created_at)
                           THEN 'manual' ELSE 'anonymous' END,
       paused_by = CASE WHEN e.created_at IS NOT NULL AND (a.created_at IS NULL OR e.created_at >= a.created_at)
                        THEN e.actor_id END,
       paused_at = CASE WHEN e.created_at IS NOT NULL AND (a.created_at IS NULL OR e.created_at >= a.created_at)
                        THEN e.created_at ELSE a.created_at END
  FROM dist.automation_rules k2
  LEFT JOIN elle e ON e.id = k2.id
  LEFT JOIN anonim a ON a.id = k2.id
 WHERE k.id = k2.id AND k.status = 'paused' AND (e.id IS NOT NULL OR a.id IS NOT NULL);
