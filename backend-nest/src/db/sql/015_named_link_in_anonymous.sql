-- 015_named_link_in_anonymous.sql — Faz 1 / Adım 4: anonim ankette de kişi bağlantısı.
--
-- Karar (2026-11-05): gizlilik modu iki tane kalır (named / anonymous), ama anonim
-- ankette de kişi ↔ soru ↔ cevap bağlantısı TUTULUR. Kimliği yalnız hassas (🔒) izni
-- olan kullanıcı panelde çözer ve her çözme audit.log'a yazılır.
-- Frontend'e kişi kimliği hiç gitmez: anket bazındaki token zaten resp.responses.id
-- (rastgele uuid). Bu yüzden yeni kolon gerekmiyor.
--
-- Bunun şemadaki sonucu: "anonimse kişi yok / zaman izi yok" kuralları kalkar,
-- yerine "her yanıt bir kişiye bağlıdır ve kişi başına dalgada tek yanıt" kuralı gelir.

-- 1) Moda bağlı iki kural düşer.
--    responses_check : (privacy_mode = 'named') = (person_id IS NOT NULL)
--    responses_check1: privacy_mode = 'named' OR submitted_at IS NULL
ALTER TABLE resp.responses DROP CONSTRAINT responses_check;
ALTER TABLE resp.responses DROP CONSTRAINT responses_check1;

-- 2) Kişi artık iki modda da zorunlu.
ALTER TABLE resp.responses ALTER COLUMN person_id SET NOT NULL;

-- 3) Kişi başına dalgada tek yanıt. resp.responses.id'nin "anket bazlı token" olarak
--    kullanılmasının dayanağı bu: (wave_id, person_id) → tek ve değişmez bir id.
ALTER TABLE resp.responses
  ADD CONSTRAINT responses_wave_person_uq UNIQUE (wave_id, person_id);

-- 4) Anonim davette zaman izini yasaklayan koruyucu gider: bağlantı zaten tutuluyor,
--    açılış/başlama saatini saklamanın gizlilik getirisi kalmadı, ölçüm kaybı oluyordu.
DROP TRIGGER invitations_anon_guard ON dist.invitations;
DROP FUNCTION dist.guard_anon_invitation();

-- dist.lock_privacy_mode (dalga yayınlandıktan sonra mod değişmez) ve raporlardaki
-- min_group (5–10 kişi altı toplu rapor gösterilmez) kurallarına DOKUNULMADI.

COMMENT ON COLUMN resp.responses.person_id IS 'yanıtı veren kişi; iki gizlilik modunda da zorunlu, kimliği yalnız 🔒 izinli çözer';
COMMENT ON COLUMN resp.responses.id IS 'rastgele uuid; frontend''e giden anket bazlı token (kişi kimliği sunucuda kalır)';
