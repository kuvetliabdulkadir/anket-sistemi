-- 087_reopen_rule_surveys.sql — K13: tek kişilik otomatik gönderim tamamlanınca zamanlayıcı anketi
-- kapatıyordu ("Bitti"); oysa kural çalışmaya devam ediyordu. Kod düzeldi (etkin kural varken
-- kapanmaz); bu yüzden kapanmış, etkin kuralı ve otomatik gönderimi olan anketler geri açılır.

UPDATE survey.surveys s SET state = 'live'
 WHERE s.state = 'closed' AND s.deleted_at IS NULL
   AND EXISTS (SELECT 1 FROM dist.automation_rules ar
                WHERE ar.survey_id = s.id AND ar.status = 'active')
   AND EXISTS (SELECT 1 FROM dist.waves w
                WHERE w.survey_id = s.id AND w.automation_rule_id IS NOT NULL);
