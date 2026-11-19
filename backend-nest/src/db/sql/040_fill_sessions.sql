-- 040_fill_sessions.sql — Faz 3 / Adım 3.8: doldurma linki güvenliği (plan K8, K13).
-- Gereksinim: docs/Doldurma Linki Güvenliği — Gereksinimler.md
--
-- İşleyiş: linkteki token ilk açılışta HARCANIR ve o cihaza verilen httpOnly çereze bağlanır
-- (fill_sessions). Sonraki istekler linkteki token + çerez birlikte doğruysa geçer. Aynı link
-- çerezsiz (başka cihazda, kopyalanmış, ağdan yakalanmış) açılırsa "başka cihazda açık" →
-- kişinin kayıtlı telefonuna SMS koduyla devralma (takeover_codes).

-- 1) Cihaz oturumu: bir link (token) → bir cihaz. Gizli değerler yalnız özet olarak saklanır.
CREATE TABLE dist.fill_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id bigint NOT NULL REFERENCES dist.invitations(id) ON DELETE CASCADE,
  token_hash    bytea NOT NULL UNIQUE,      -- linkteki (harcanmış) token'ın sha256'sı
  secret_hash   bytea NOT NULL,             -- cihazdaki çerez değerinin sha256'sı
  via           text NOT NULL CHECK (via IN ('link', 'takeover')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz                 -- devralmada eski cihaz düşer
);
CREATE INDEX fill_sessions_active_idx ON dist.fill_sessions (invitation_id) WHERE revoked_at IS NULL;

-- 2) Devralma kodu: davet başına tek etkin kod. 6 hane, 5 dakika, en çok 5 deneme;
--    5 yanlışta davet 15 dakika kilitlenir (locked_until). Kod yalnız özet olarak saklanır.
CREATE TABLE dist.takeover_codes (
  invitation_id bigint PRIMARY KEY REFERENCES dist.invitations(id) ON DELETE CASCADE,
  code_hash     bytea,                      -- NULL = kod harcandı / yok (kilit kaydı kalabilir)
  expires_at    timestamptz,
  attempts      smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  locked_until  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((code_hash IS NULL) = (expires_at IS NULL))
);

-- 3) Yarım cevabın anahtarı (K13): token harcandığı için anahtar artık token'dan türetilemez.
--    Davet başına rastgele 32 bayt, kurum ana anahtarından türetilen anahtarla şifreli saklanır.
--    Anahtar silinirse taslak okunamaz (kripto-imha).
ALTER TABLE dist.invitations ADD COLUMN draft_key_enc bytea;

COMMENT ON COLUMN resp.drafts.answers_ct IS 'davetin draft_key_enc anahtarıyla şifreli (040; önceden token''dan türetiliyordu)';
