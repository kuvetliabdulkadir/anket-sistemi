-- Kişi ve rol taramalarında oturum ayarını satır başına değil, sorgu başına oku.
-- Kapsam ve üst kayıt denetimi 080 ile aynı kalır.
ALTER POLICY tenant_scope ON people.persons
  USING (
    (SELECT current_setting('anket.tenant', true) = 'system')
    OR tenant_id = (SELECT NULLIF(NULLIF(current_setting('anket.tenant', true), 'system'), '')::bigint)
  )
  WITH CHECK (
    (SELECT current_setting('anket.tenant', true) = 'system')
    OR tenant_id = (SELECT NULLIF(NULLIF(current_setting('anket.tenant', true), 'system'), '')::bigint)
  );

ALTER POLICY tenant_scope ON people.person_roles
  USING (
    (SELECT current_setting('anket.tenant', true) = 'system')
    OR EXISTS (SELECT FROM people.persons p WHERE p.id = person_roles.person_id)
  )
  WITH CHECK (
    (SELECT current_setting('anket.tenant', true) = 'system')
    OR EXISTS (SELECT FROM people.persons p WHERE p.id = person_roles.person_id)
  );
