-- 027_message_template_fields.sql — Faz 1 kapanışı: mesaj şablonlarının eksik alanları.
--
-- Tablo 007_dist.sql'de kuruldu ama arayüz sözleşmesi (frontend/packages/api/src/settings.ts
-- → MessageTemplateFull) dört alan daha istiyor: şablon kurumsal mı, türünün varsayılanı mı,
-- kim ne zaman güncelledi. Sahiplik için created_by de gerekiyor: kurumsal OLMAYAN şablonu
-- yalnız sahibi kullanır.

-- ---------------------------------------------------------------------
-- 1. Kurumsal / kişisel
-- ---------------------------------------------------------------------
-- Kurumsal şablonu herkes kullanır; kişisel şablon yalnız sahibinindir. Varsayılan
-- kurumsal: panelden açılan şablonlar ortak kullanım içindir.
ALTER TABLE dist.message_templates
  ADD COLUMN corporate boolean NOT NULL DEFAULT true,
  ADD COLUMN created_by bigint REFERENCES iam.users(id),
  ADD COLUMN updated_by bigint REFERENCES iam.users(id),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

COMMENT ON COLUMN dist.message_templates.corporate IS
  'kurumsal: herkes kullanır · false: yalnız sahibi (created_by) kullanır';
COMMENT ON COLUMN dist.message_templates.created_by IS
  'şablonu açan kullanıcı; kişisel şablonun sahibi. Eski kayıtlarda NULL olabilir';

-- ---------------------------------------------------------------------
-- 2. Türünün varsayılanı
-- ---------------------------------------------------------------------
-- Gönderim sihirbazı davet/hatırlatma metnini seçmeden gönderemez; varsayılan şablon
-- o seçimi hazır getirir. Kanal ve tür başına EN FAZLA BİR varsayılan olabilir:
-- SMS davetinin varsayılanı ile WhatsApp davetinin varsayılanı ayrıdır.
ALTER TABLE dist.message_templates
  ADD COLUMN is_default boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX message_templates_default_uq
  ON dist.message_templates (tenant_id, channel, kind)
  WHERE is_default AND status = 'active';

COMMENT ON COLUMN dist.message_templates.is_default IS
  'kanal + tür başına tek varsayılan (kısmi tekil indeks); varsayılan şablon silinemez';

-- ---------------------------------------------------------------------
-- 3. Tür listesi
-- ---------------------------------------------------------------------
-- kind bugüne kadar serbest metindi. Sözleşmede üç değer var: invite (davet),
-- reminder (hatırlatma), takeover (devralma/müşteri takibi). Yazım hatasıyla dördüncü
-- bir tür oluşmasın diye kısıt konuyor.
ALTER TABLE dist.message_templates
  ADD CONSTRAINT message_templates_kind_ck
      CHECK (kind IN ('invite', 'reminder', 'takeover'));

COMMENT ON COLUMN dist.message_templates.kind IS
  'invite: davet · reminder: hatırlatma · takeover: devralma (müşteri takibi)';
