BEGIN;

DO $$ BEGIN
  EXECUTE format('REVOKE CREATE, TEMPORARY ON DATABASE %I FROM PUBLIC, anket_api', current_database());
END $$;
GRANT USAGE ON SCHEMA public, sys, iam, org, people, survey, dist, resp, report, act, audit TO anket_api;
REVOKE CREATE ON SCHEMA public, sys, iam, org, people, survey, dist, resp, report, act, audit FROM PUBLIC, anket_api;
REVOKE ALL ON ALL TABLES IN SCHEMA sys, iam, org, people, survey, dist, resp, report, act, audit FROM anket_api;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA sys, iam, org, people, survey, dist, resp, report, act, audit FROM anket_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA sys, iam, org, people, survey, dist, resp, report, act TO anket_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA sys, iam, org, people, survey, dist, resp, report, act, audit TO anket_api;
GRANT SELECT, INSERT ON audit.log TO anket_api;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON audit.log FROM PUBLIC, anket_api;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON iam.permissions FROM PUBLIC, anket_api;
REVOKE ALL ON public.schema_migrations FROM PUBLIC, anket_api;

COMMIT;
