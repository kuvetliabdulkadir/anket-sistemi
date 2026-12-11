#!/bin/sh
set -eu
: "${DB_APP_PASSWORD:?DB_APP_PASSWORD gerekli}"
: "${DB_MIGRATION_PASSWORD:?DB_MIGRATION_PASSWORD gerekli}"
: "${PGPASSWORD:?DB_PASSWORD gerekli}"
if [ "$DB_APP_PASSWORD" = "$DB_MIGRATION_PASSWORD" ] ||
   [ "$DB_APP_PASSWORD" = "$PGPASSWORD" ] || [ "$DB_MIGRATION_PASSWORD" = "$PGPASSWORD" ]; then
  echo 'Yönetici, göç ve API parolaları farklı olmalı.' >&2
  exit 1
fi

exec psql -X --no-password -v ON_ERROR_STOP=1 <<'SQL'
\getenv app_password DB_APP_PASSWORD
\getenv migration_password DB_MIGRATION_PASSWORD
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'anket' OR current_user IN ('anket_api', 'anket_migrator') THEN
    RAISE EXCEPTION 'Rol hazırlığı anket veritabanında kurulum yöneticisiyle çalışmalı';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anket_api') THEN
    CREATE ROLE anket_api;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anket_migrator') THEN
    CREATE ROLE anket_migrator;
  END IF;
  IF EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
             WHERE r.rolname IN ('anket_api', 'anket_migrator')) THEN
    RAISE EXCEPTION 'Uygulama ve göç rollerinin başka rollere üyeliği olmamalı';
  END IF;
END $$;
ALTER ROLE anket_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD :'app_password';
ALTER ROLE anket_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD :'migration_password';
ALTER DATABASE anket OWNER TO anket_migrator;
REVOKE CREATE, TEMPORARY ON DATABASE anket FROM PUBLIC, anket_api;
GRANT CONNECT ON DATABASE anket TO anket_api, anket_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anket_api;
GRANT USAGE ON SCHEMA public TO anket_api;
GRANT USAGE, CREATE ON SCHEMA public TO anket_migrator;

-- Var olan birimin yalnız uygulama şemalarını ve göç defterini devret.
DO $$
DECLARE
  schemas text[] := ARRAY['sys','iam','org','people','survey','dist','resp','report','act','audit'];
  obj record;
BEGIN
  FOR obj IN SELECT oid, nspname FROM pg_namespace
    WHERE nspname = ANY(schemas) AND nspowner <> 'anket_migrator'::regrole
  LOOP
    EXECUTE format('ALTER SCHEMA %I OWNER TO anket_migrator', obj.nspname);
  END LOOP;

  FOR obj IN SELECT n.nspname, c.relname, c.relkind
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p','v','m','S') AND c.relowner <> 'anket_migrator'::regrole
      AND (n.nspname = ANY(schemas) OR (n.nspname = 'public' AND c.relname = 'schema_migrations'))
      AND (c.relkind <> 'S' OR NOT EXISTS (
        SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
          AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a','i')
      ))
  LOOP
    EXECUTE format('ALTER %s %I.%I OWNER TO anket_migrator',
      CASE obj.relkind WHEN 'S' THEN 'SEQUENCE' WHEN 'v' THEN 'VIEW'
        WHEN 'm' THEN 'MATERIALIZED VIEW' ELSE 'TABLE' END, obj.nspname, obj.relname);
  END LOOP;

  FOR obj IN SELECT n.nspname, t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = ANY(schemas) AND t.typtype = 'e' AND t.typowner <> 'anket_migrator'::regrole
  LOOP
    EXECUTE format('ALTER TYPE %I.%I OWNER TO anket_migrator', obj.nspname, obj.typname);
  END LOOP;

  FOR obj IN SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS arguments
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = ANY(schemas) AND p.proowner <> 'anket_migrator'::regrole
  LOOP
    EXECUTE format('ALTER ROUTINE %I.%I(%s) OWNER TO anket_migrator', obj.nspname, obj.proname, obj.arguments);
  END LOOP;
END $$;
COMMIT;
SQL
