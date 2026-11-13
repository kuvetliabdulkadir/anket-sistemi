-- 025_manager_hierarchy.sql — Faz 1 / Adım 15: Yöneticiler ve yetkiler.
--
-- Arayüz sözleşmesi (frontend/packages/api/src/managers.ts) şemada karşılığı olmayan üç şey
-- istiyor. Dördüncü eksik (portal kalıntıları: portalSub, pending, reject) göç değil karar
-- işiydi: portal 014'te kaldırıldığı için "Onay bekleyenler" ekranı DAVET KUYRUĞUNA
-- dönüşüyor (karar 2026-11-13). Onun için şema değişikliği gerekmiyor —
-- iam.users.password IS NULL zaten "davet bağlantısı kullanılmadı" demek ve kimin ne zaman
-- davet edildiği iam.password_tokens'ta duruyor.

-- ---------------------------------------------------------------------
-- 1. Yönetici hiyerarşisi
-- ---------------------------------------------------------------------
-- "Kim kimin altında" bilgisi. Kuralın kendisi serviste: alt yöneticinin yetkisi ve
-- kapsamı üstünü AŞAMAZ. Hiyerarşi görünümü de bu kolona dayanıyor.
--
-- Üst yönetici silinmez, pasife alınır; bu yüzden ON DELETE yok. Üst yönetici pasife
-- alınınca altındakiler yerinde kalır (yetki hesabı o an yeniden değerlendirilir).
ALTER TABLE iam.users
  ADD COLUMN parent_id bigint REFERENCES iam.users(id),
  ADD CONSTRAINT users_parent_self_chk CHECK (parent_id IS NULL OR parent_id <> id);

CREATE INDEX users_parent_idx ON iam.users (parent_id) WHERE parent_id IS NOT NULL;

COMMENT ON COLUMN iam.users.parent_id IS
  'üst yönetici; NULL = en üst. Alt yöneticinin yetkisi ve kapsamı üstünü aşamaz (kural serviste)';

-- Döngü (A -> B -> A) veritabanında değil serviste engelleniyor: zincir kısa, kontrol
-- yazma anında yapılıyor ve tetikleyici yazmamayı tercih ediyoruz.

-- ---------------------------------------------------------------------
-- 2. Kapsamın kişi türü boyutu
-- ---------------------------------------------------------------------
-- Kapsam bugüne kadar yalnız birim ağacıydı. Sözleşme bir boyut daha istiyor: yönetici
-- yalnız çalışanlara anket gönderebilsin, müşterilere gönderemesin gibi.
--
-- NULL = tür sınırı yok (hepsi). Boş dizi YASAK: "hiçbir türü göremez" demek olurdu ki
-- o zaman atamanın kendisi anlamsız.
ALTER TABLE iam.role_assignments
  ADD COLUMN person_types people.person_type[],
  ADD CONSTRAINT role_assignments_types_chk
      CHECK (person_types IS NULL OR array_length(person_types, 1) > 0);

COMMENT ON COLUMN iam.role_assignments.person_types IS
  'kapsamın kişi türü boyutu; NULL = sınır yok. Birim boyutu unit_path ile';

-- ---------------------------------------------------------------------
-- 3. Kullanıcıya özel izin: eklenen VE çıkarılan
-- ---------------------------------------------------------------------
-- iam.special_grants bugüne kadar yalnız "bu kullanıcıya şu izni ayrıca ver" tutuyordu.
-- Sözleşmede bunun tersi de var: paketin verdiği bir izni TEK kullanıcıdan almak
-- (ManagerBody.removed). İki ayrı tablo açmak yerine aynı tabloya yön ekleniyor.
--
-- Çıkarma kaydı da gerekçe ister (reason NOT NULL): "bu izin neden alınmış" sorusunun
-- cevabı denetimde aranır. Panel gerekçe sormuyorsa servis kısa bir sabit yazar.
ALTER TABLE iam.special_grants
  ADD COLUMN mode text NOT NULL DEFAULT 'add'
      CHECK (mode IN ('add', 'remove'));

-- Aynı izin aynı kullanıcıda iki kez duramaz: hem verilmiş hem alınmış olamaz.
CREATE UNIQUE INDEX special_grants_user_perm_uq
  ON iam.special_grants (user_id, permission_id);

COMMENT ON TABLE iam.special_grants IS
  'kullanıcıya özel izin: mode=add pakete EK, mode=remove paketten ÇIKARILAN';
COMMENT ON COLUMN iam.special_grants.mode IS
  'add: izni ayrıca verir · remove: paketin verdiği izni bu kullanıcıdan alır';
COMMENT ON COLUMN iam.special_grants.expires_at IS
  'süreli izin bitişi; NULL = süresiz. Hassas izinlerde panelde bitiş günü sorulur';
