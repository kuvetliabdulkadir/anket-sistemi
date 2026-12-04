-- 063_action_trigger.sql — Cevap gelince kuraldan aksiyon açma (tetikleyici 1).
-- Aynı davetten aynı kural için tek aksiyon: (rule_id, source_invitation_id) tekil.
-- Yalnız isimli gönderimlerde kullanılır (anonim cevap tek başına aksiyona bağlanmaz).
ALTER TABLE act.actions
  ADD COLUMN source_invitation_id bigint REFERENCES dist.invitations(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX actions_rule_invitation_uq ON act.actions (rule_id, source_invitation_id)
  WHERE rule_id IS NOT NULL AND source_invitation_id IS NOT NULL;
