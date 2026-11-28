-- 055_session_code_stepup.sql — 28 Kasım: ham veri indirmede kod kuralı.
-- stepup_at girişin ikinci adımında da tazeleniyor; bu yüzden girişten sonraki 5 dakikada ham indirme
-- kodsuz geçiyordu. code_stepup_at YALNIZ kod penceresinden (POST /auth/totp/stepup) girilen kodla yazılır;
-- ham indirme (report-exports) buna bakar, görüntüleme eskisi gibi stepup_at'e bakar.
ALTER TABLE iam.sessions ADD COLUMN code_stepup_at timestamptz;
COMMENT ON COLUMN iam.sessions.code_stepup_at IS 'kod penceresinden girilen son kod (girişteki kod sayılmaz); ham indirme 5 dk içinde ister';
