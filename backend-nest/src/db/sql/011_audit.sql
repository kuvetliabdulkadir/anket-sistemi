-- ---------------------------------------------------------------------
-- audit — hash zincirli denetim kaydı (yalnız ekleme)
-- ---------------------------------------------------------------------
CREATE TABLE audit.log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
  actor_id    bigint REFERENCES iam.users(id),
  action      text NOT NULL,                 -- report.view, export.create, role.assign ...
  subject_type text,
  subject_id  text,
  meta        jsonb,
  ip          inet,
  prev_hash   bytea,
  hash        bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_tenant_time_idx ON audit.log (tenant_id, created_at);

-- Değiştirme hiçbir zaman yok. Silme yalnız temizleme işi (anket.retention_purge = on)
-- yaparken ve en az 1 yıllık kayıtlar için; süre retention.audit_days ayarından gelir.
CREATE FUNCTION audit.no_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('anket.retention_purge', true) = 'on'
     AND OLD.created_at < now() - interval '365 days' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit.log yalnız ekleme kabul eder (eski kayıtlar yalnız temizleme işiyle silinir)';
END $$;
CREATE TRIGGER audit_log_immutable BEFORE UPDATE OR DELETE ON audit.log
  FOR EACH ROW EXECUTE FUNCTION audit.no_mutation();

