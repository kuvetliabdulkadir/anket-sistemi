-- 082_external_units_scope.sql — Dış API anahtarlarına 'units:write' kapsamı ekler (POST /api/external/units).
-- people.import_batches zaten source = 'push' ve entity = 'units' değerlerini kabul ediyor (göç 023/024).
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'sys.api_keys'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%events:write%';
  IF c IS NOT NULL THEN
    EXECUTE format('ALTER TABLE sys.api_keys DROP CONSTRAINT %I', c);
  END IF;
END $$;

ALTER TABLE sys.api_keys
  ADD CONSTRAINT api_keys_scopes_check CHECK (
    cardinality(scopes) > 0
    AND scopes <@ ARRAY['events:write', 'actions:read', 'actions:write', 'units:write']
  );
