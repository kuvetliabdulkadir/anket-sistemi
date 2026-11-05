<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * dist — gönderim (wave), davet, mesaj, kanal.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            CREATE TABLE dist.channel_accounts (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              channel     dist.channel NOT NULL,
              provider    text NOT NULL,                 -- SMS firması belli olunca
              sender_id   text,                          -- gönderen başlığı
              credentials_enc bytea NOT NULL,
              is_default  boolean NOT NULL DEFAULT false,
              status      sys.record_status NOT NULL DEFAULT 'active',
              deactivated_at timestamptz,                -- süre dolunca: kullanılmamışsa silinir, kullanılmışsa credentials_enc boşaltılır
              CHECK ((status = 'passive') = (deactivated_at IS NOT NULL))
            );
            CREATE UNIQUE INDEX channel_default_uq ON dist.channel_accounts (tenant_id, channel) WHERE is_default;

            CREATE TABLE dist.message_templates (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              channel     dist.channel NOT NULL,
              kind        text NOT NULL,                 -- invite / reminder
              name        text NOT NULL,
              body        text NOT NULL,                 -- {ad} {anket_adi} {son_tarih} {link}
              wa_template_name text,
              wa_approval text,                          -- approved / pending / rejected
              status      sys.record_status NOT NULL DEFAULT 'active',
              deactivated_at timestamptz,                -- süre dolunca: kullanılmamışsa silinir
              CHECK ((status = 'passive') = (deactivated_at IS NOT NULL))
            );

            CREATE TABLE dist.waves (                   -- Gönderim
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              version_id  bigint NOT NULL REFERENCES survey.versions(id),
              name        text NOT NULL,                 -- "Çalışan Deneyimi — 4. Çeyrek"
              privacy_mode survey.privacy_mode NOT NULL DEFAULT 'anonymous',  -- gönderim başına, yayında kilitli
              min_group   smallint NOT NULL DEFAULT 5 CHECK (min_group BETWEEN 5 AND 10),  -- taban 5; kurum yükseltebilir, düşüremez
              audience_def jsonb NOT NULL,               -- birimler, gruplar, kişiler, hariçler
              recipient_ct int NOT NULL DEFAULT 0,
              channel_policy text NOT NULL DEFAULT 'sms',-- sms / whatsapp / whatsapp_sms_fallback
              invite_template_id   bigint REFERENCES dist.message_templates(id),
              reminder_template_id bigint REFERENCES dist.message_templates(id),
              opens_at    timestamptz NOT NULL,          -- gönderen zamanlar; hatırlatmalar aynı saatte gider
              closes_at   timestamptz NOT NULL,
              reminder_every_days smallint DEFAULT 3,
              reminder_max smallint NOT NULL DEFAULT 2 CHECK (reminder_max BETWEEN 0 AND 3),
              state       dist.wave_state NOT NULL DEFAULT 'scheduled',
              takeover_policy text NOT NULL DEFAULT 'otp',  -- başka cihazdan açılış
              is_test     boolean NOT NULL DEFAULT false,
              created_by  bigint NOT NULL REFERENCES iam.users(id),
              created_at  timestamptz NOT NULL DEFAULT now(),
              CHECK (closes_at > opens_at)
            );
            CREATE INDEX waves_version_idx ON dist.waves (version_id);

            CREATE TABLE dist.invitations (             -- Davet: kişiye özel, tek kullanımlık link
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              wave_id     bigint NOT NULL REFERENCES dist.waves(id),
              person_id   bigint NOT NULL REFERENCES people.persons(id),
              token_hash  bytea NOT NULL UNIQUE,         -- linkteki token'ın SHA-256'sı; token saklanmaz
              token_ver   smallint NOT NULL DEFAULT 1,
              delivery_state dist.delivery_state NOT NULL DEFAULT 'queued',
              progress_state dist.progress_state NOT NULL DEFAULT 'none',
              unit_id_snap   bigint NOT NULL REFERENCES org.units(id),
              unit_path_snap ltree NOT NULL,
              person_type_snap people.person_type NOT NULL,
              reminders_sent smallint NOT NULL DEFAULT 0,
              opened_at   timestamptz,                   -- yalnız isimli; anonimde boş kalır (tetikleyici)
              started_at  timestamptz,                   -- yalnız isimli; anonimde boş kalır (tetikleyici)
              expired_at  timestamptz,
              lease_holder uuid,                         -- eş zamanlı doldurma engeli (kira)
              lease_epoch int NOT NULL DEFAULT 0,
              lease_until timestamptz,
              UNIQUE (wave_id, person_id)
            );
            CREATE INDEX invitations_reminder_idx ON dist.invitations (wave_id)
              WHERE progress_state <> 'completed';

            CREATE TABLE dist.messages (
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              invitation_id bigint NOT NULL REFERENCES dist.invitations(id),
              kind        text NOT NULL,                 -- invite / reminder / otp / test
              channel     dist.channel NOT NULL,
              channel_account_id bigint NOT NULL REFERENCES dist.channel_accounts(id),
              template_id bigint REFERENCES dist.message_templates(id),
              to_bidx     bytea NOT NULL,                -- numaranın kör indeksi; metin ve link saklanmaz
              provider_msg_id text,
              state       dist.delivery_state NOT NULL DEFAULT 'queued',
              error_code  text,
              error_reason text,                         -- invalid_number / operator_reject / not_on_whatsapp / no_consent
              segments    smallint,
              cost        numeric(10,4),
              idem_key    text NOT NULL UNIQUE,          -- aynı mesajın iki kez gitmesini engeller
              created_at  timestamptz NOT NULL DEFAULT now()
            );
            CREATE INDEX messages_invitation_idx ON dist.messages (invitation_id);
            CREATE UNIQUE INDEX messages_provider_uq ON dist.messages (channel_account_id, provider_msg_id)
              WHERE provider_msg_id IS NOT NULL;

            CREATE TABLE dist.message_events (          -- sağlayıcı webhook'ları
              id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
              message_id  bigint NOT NULL REFERENCES dist.messages(id),
              state       dist.delivery_state NOT NULL,
              raw         jsonb,
              occurred_at timestamptz NOT NULL,
              received_at timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE dist.suppressions (            -- gönderilmeyecek numaralar (ret, geçersiz)
              tenant_id   bigint NOT NULL REFERENCES sys.tenants(id),
              channel     dist.channel NOT NULL,
              to_bidx     bytea NOT NULL,
              reason      text NOT NULL,
              created_at  timestamptz NOT NULL DEFAULT now(),
              PRIMARY KEY (tenant_id, channel, to_bidx)
            );
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            DROP TABLE IF EXISTS dist.suppressions, dist.message_events, dist.messages,
                                 dist.invitations, dist.waves, dist.message_templates,
                                 dist.channel_accounts CASCADE;
            SQL);
    }
};
