-- 075_report_access.sql — Anket bazında rapor erişimi.
-- standard: bugünkü kural (rapor izni + birim kapsamı; sahip her şeyi görür).
-- restricted: yalnız sahip ve report_viewers listesindekiler (onlar da kendi birim kapsamıyla);
-- süper yönetici ve tüm birimlere yetkili yöneticiler de bu kurala tabidir.
-- Anket düzeyindedir (sürüm dışı): yayından sonra da değiştirilebilir.
ALTER TABLE survey.surveys
  ADD COLUMN report_access text NOT NULL DEFAULT 'standard'
    CONSTRAINT surveys_report_access_check CHECK (report_access IN ('standard', 'restricted'));

-- Raporu görebilecekler. Aynı kişi bir ankette tek satır (PK).
CREATE TABLE survey.report_viewers (
  survey_id  bigint NOT NULL REFERENCES survey.surveys(id) ON DELETE CASCADE,
  user_id    bigint NOT NULL REFERENCES iam.users(id) ON DELETE CASCADE,
  added_by   bigint REFERENCES iam.users(id) ON DELETE SET NULL,
  added_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (survey_id, user_id)
);
-- "Bu kullanıcı hangi anketlerin listesinde" (rapor listesi süzgeci)
CREATE INDEX report_viewers_user_idx ON survey.report_viewers (user_id);

-- Kurum ayrımı veritabanında da korunur: listeye anketle aynı kurumdan olmayan kullanıcı eklenemez.
CREATE FUNCTION survey.report_viewers_same_tenant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM survey.surveys s JOIN iam.users u ON u.tenant_id = s.tenant_id
     WHERE s.id = NEW.survey_id AND u.id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Rapor erişim listesine başka kurumdan kullanıcı eklenemez';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER report_viewers_tenant BEFORE INSERT OR UPDATE ON survey.report_viewers
  FOR EACH ROW EXECUTE FUNCTION survey.report_viewers_same_tenant();
