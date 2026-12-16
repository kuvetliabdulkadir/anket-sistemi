-- Tablo sahibi bakım ve migration yapabilir. API ayrı, NOBYPASSRLS bir rolle çalışır.
-- Kapsamı ayarlanmamış bağlantılar hiçbir kuruma erişemez.
DO $$
DECLARE
  t record;
  system_scope constant text := 'current_setting(''anket.tenant'', true) = ''system''';
  tenant_scope constant text := 'NULLIF(NULLIF(current_setting(''anket.tenant'', true), ''system''), '''')::bigint';
  predicate text;
BEGIN
  FOR t IN
    SELECT c.oid::regclass AS relation, a.attname AS key, NOT a.attnotnull AS shared
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND NOT a.attisdropped
    WHERE n.nspname IN ('sys','iam','org','people','survey','dist','resp','report','act','audit')
      AND c.relkind IN ('r','p')
      AND (a.attname = 'tenant_id' OR (c.oid = 'sys.tenants'::regclass AND a.attname = 'id'))
  LOOP
    predicate := format('%s OR %I = %s', system_scope, t.key, tenant_scope);
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t.relation);
    EXECUTE format('CREATE POLICY tenant_scope ON %s USING (%s) WITH CHECK (%s)',
                   t.relation, predicate, predicate);
    -- Hazır soru ve şablonlar ortak okunur. Değişiklik yalnız sistem kapsamında.
    IF t.shared THEN
      EXECUTE format('CREATE POLICY shared_read ON %s FOR SELECT USING (tenant_id IS NULL AND %s IS NOT NULL)',
                     t.relation, tenant_scope);
    END IF;
  END LOOP;

  -- Alt kayıtların sahibi, kendisi de RLS ile filtrelenen üst kayıttır.
  FOR t IN SELECT * FROM (VALUES
    ('org.unit_history','unit_id','org.units'),
    ('iam.role_permissions','role_id','iam.roles'),
    ('iam.role_assignments','user_id','iam.users'),
    ('iam.special_grants','user_id','iam.users'),
    ('iam.sessions','user_id','iam.users'),
    ('iam.user_totp','user_id','iam.users'),
    ('iam.totp_recovery_codes','user_id','iam.users'),
    ('iam.password_tokens','user_id','iam.users'),
    ('people.unit_assignments','person_id','people.persons'),
    ('people.person_history','person_id','people.persons'),
    ('people.person_roles','person_id','people.persons'),
    ('people.group_members','group_id','people.groups'),
    ('people.import_rows','batch_id','people.import_batches'),
    ('survey.versions','survey_id','survey.surveys'),
    ('survey.sections','version_id','survey.versions'),
    ('survey.questions','version_id','survey.versions'),
    ('survey.question_options','question_id','survey.questions'),
    ('survey.matrix_rows','question_id','survey.questions'),
    ('survey.logic_rules','version_id','survey.versions'),
    ('survey.report_viewers','survey_id','survey.surveys'),
    ('dist.invitations','wave_id','dist.waves'),
    ('dist.fill_sessions','invitation_id','dist.invitations'),
    ('dist.takeover_codes','invitation_id','dist.invitations'),
    ('dist.message_events','message_id','dist.messages'),
    ('dist.wave_reminders','wave_id','dist.waves'),
    ('dist.automation_runs','event_id','dist.automation_events'),
    ('dist.action_routes','rule_id','dist.action_rules'),
    ('resp.drafts','invitation_id','dist.invitations'),
    ('resp.comments','response_id','resp.responses'),
    ('resp.answers','response_id','resp.responses'),
    ('report.agg_participation','wave_id','dist.waves'),
    ('report.agg_question','wave_id','dist.waves'),
    ('report.shares','view_id','report.saved_views'),
    ('report.query_log','wave_id','dist.waves'),
    ('act.followers','action_id','act.actions'),
    ('act.updates','action_id','act.actions')
  ) AS links(child, fk, parent)
  LOOP
    predicate := format('%s OR EXISTS (SELECT FROM %s p WHERE p.id = %s.%I)',
                        system_scope, t.parent, t.child, t.fk);
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t.child);
    EXECUTE format('CREATE POLICY tenant_scope ON %s USING (%s) WITH CHECK (%s)',
                   t.child, predicate, predicate);
  END LOOP;
END $$;

-- Bu tablolarda üst kayıt iş akışına göre değişir. USING aynı zamanda WITH CHECK'tir.
ALTER TABLE dist.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON dist.messages USING (
  current_setting('anket.tenant', true) = 'system' OR
  CASE WHEN invitation_id IS NOT NULL THEN
    EXISTS (SELECT FROM dist.invitations i WHERE i.id = messages.invitation_id)
  ELSE EXISTS (SELECT FROM iam.users u WHERE u.id = messages.user_id) END
);
ALTER TABLE resp.photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON resp.photos USING (
  current_setting('anket.tenant', true) = 'system' OR
  CASE WHEN invitation_id IS NOT NULL THEN
    EXISTS (SELECT FROM dist.invitations i WHERE i.id = photos.invitation_id)
  ELSE EXISTS (SELECT FROM resp.responses r WHERE r.id = photos.response_id) END
);
