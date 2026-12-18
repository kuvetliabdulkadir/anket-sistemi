// Gelen olaylar ve olay → kural işleme SQL'i (Faz 3 / 3.11c).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import { siraSec } from '../../messaging/lib/channel-choice.js';
import { epostaMetni } from '../../messaging/lib/email-override.js';
import { kuralNormalle, type RuleConfig } from '../lib/rule-rules.js';

/**
 * K7: davet (i) kişiye hiç ulaşmadı mı — en az bir davet mesajı var ve hepsi başarısız.
 * Mesajı henüz oluşmamış (planlı) davet ulaşmamış sayılmaz: yakında gidecektir.
 */
const HIC_ULASMADI = sql`(
  EXISTS (SELECT 1 FROM dist.messages m WHERE m.invitation_id = i.id AND m.kind = 'invite')
  AND NOT EXISTS (SELECT 1 FROM dist.messages m
                   WHERE m.invitation_id = i.id AND m.kind = 'invite' AND m.state <> 'failed'))`;

export interface OlayKaydi {
  id: string;
  tenant_id: string;
  event_type: string;
  occurred_on: string;
  occurred_at: Date;
  phone_enc: Buffer | null;
  phone_bidx: Buffer | null;
  phone_last4: string | null;
  name: string;
  dealer_unit_id: string | null;
  dealer_path: string | null;
  category: string | null;
}

export interface IslenecekKural {
  id: string;
  owner_id: string;
  status: 'active' | 'paused';
  survey_id: string;
  version_id: string | null;
  config: RuleConfig;
  /**
   * Kural sahibi hâlâ anketin sahibi ve etkin kullanıcı mı (anket devredilmiş olabilir); ayrıca
   * anket, sahip ve birimlerin hepsi kuralın kurumunda mı (eski hatalı kayıt çalışmaz).
   */
  owner_ok: boolean;
  owner_super: boolean;
  /** Yayındaki sürüm anonim (ya da gizlilik yazılmamış): otomatik gönderim isimli olduğu için kural çalışmaz (K12). */
  anonim: boolean;
}

export interface Kisi {
  id: string;
  sms_ok: boolean;
  wa_ok: boolean;
  email_ok: boolean;
  has_email: boolean;
  active: boolean;
  first_name: string;
  last_name: string;
  unit_id: string;
  unit_path: string;
  roles: string[];
}

@Injectable()
export class EventsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Kurumun bayi birimleri (ad ve kodla eşleme için). */
  async dealers(
    tenantId: string,
  ): Promise<{ id: string; name: string; code: string | null }[]> {
    const { rows } = await sql<{
      id: string;
      name: string;
      code: string | null;
    }>`
      SELECT u.id::text AS id, u.name, u.code FROM org.units u JOIN org.unit_types t ON t.id = u.type_id
       WHERE u.tenant_id = ${tenantId}::bigint AND u.status = 'active' AND t.is_dealer
    `.execute(this.db);
    return rows;
  }

  /** Tür "bayi gibi davranır" mı (yüklemede yeni bayi açılırken denetlenir). */
  async isDealerType(tenantId: string, typeId: string): Promise<boolean> {
    if (!/^\d+$/.test(typeId)) return false;
    const { rows } = await sql<{ ok: boolean }>`
      SELECT true AS ok FROM org.unit_types
       WHERE tenant_id = ${tenantId}::bigint AND id = ${typeId}::bigint AND is_dealer
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Olayı yazar; aynı gün aynı kişinin aynı olayı daha önce yüklendiyse null (tekrar). */
  async insert(v: {
    tenantId: string;
    eventType: string;
    on: string;
    phoneEnc: Buffer | null;
    phoneBidx: Buffer | null;
    last4: string | null;
    name: string;
    dealerId: string | null;
    category: string | null;
    attributes?: Record<string, string | number>;
    source: 'import' | 'history' | 'test';
    userId: string;
  }): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO dist.automation_events (tenant_id, event_type, occurred_on, occurred_at, phone_enc, phone_bidx,
                                          phone_last4, name, dealer_unit_id, category, source, created_by, attributes)
      VALUES (${v.tenantId}::bigint, ${v.eventType}, ${v.on}::date, (${v.on}::date + time '12:00') AT TIME ZONE 'Europe/Istanbul',
              ${v.phoneEnc}, ${v.phoneBidx}, ${v.last4}, ${v.name}, ${v.dealerId}::bigint, ${v.category}, ${v.source},
              ${v.userId}::bigint, ${JSON.stringify(v.attributes ?? {})}::jsonb)
      ON CONFLICT DO NOTHING
      RETURNING id::text AS id
    `.execute(this.db);
    return rows[0]?.id ?? null;
  }

  async event(id: string): Promise<OlayKaydi | null> {
    const { rows } = await sql<OlayKaydi>`
      SELECT e.id::text AS id, e.tenant_id::text AS tenant_id, e.event_type, to_char(e.occurred_on, 'YYYY-MM-DD') AS occurred_on,
             e.occurred_at, e.phone_enc, e.phone_bidx, e.phone_last4, e.name, e.dealer_unit_id::text AS dealer_unit_id,
             du.path::text AS dealer_path, e.category
        FROM dist.automation_events e LEFT JOIN org.units du ON du.id = e.dealer_unit_id
       WHERE e.id = ${id}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Bu olay türüne bakan etkin ve duraklatılmış kurallar (duraklatılmış → "atlandı: duraklatılmış"). */
  async rulesFor(
    tenantId: string,
    eventType: string,
    sadeceKural?: string,
  ): Promise<IslenecekKural[]> {
    const { rows } = await sql<IslenecekKural>`
      SELECT k.id::text AS id, k.owner_id::text AS owner_id, k.status, k.survey_id::text AS survey_id,
             (SELECT v.id::text FROM survey.versions v WHERE v.survey_id = k.survey_id AND v.state = 'published'
               ORDER BY v.no DESC LIMIT 1) AS version_id, k.config,
             coalesce(s.owner_id = k.owner_id AND u.status = 'active'
               -- Kurum izolasyonu: yabancı anket/sahip/birim taşıyan kural planlamaz, duraklatılır
               AND s.tenant_id = k.tenant_id AND u.tenant_id = k.tenant_id
               AND NOT EXISTS (
                 SELECT 1 FROM jsonb_array_elements_text(
                          CASE WHEN jsonb_typeof(k.config->'units') = 'array' THEN k.config->'units' ELSE '[]'::jsonb END) x(id)
                  WHERE NOT EXISTS (SELECT 1 FROM org.units ou WHERE ou.tenant_id = k.tenant_id AND ou.id::text = x.id)),
               false) AS owner_ok,
             u.is_super_admin AS owner_super,
             -- Gizlilik yayındaki son sürümden; yazılmamışsa anonim sayılır (anket listesiyle aynı varsayılan).
             -- Yayında sürüm yoksa burada anonim sayılmaz (o durum ayrıca ele alınır).
             COALESCE((SELECT COALESCE(v.definition->'settings'->>'privacy', 'anonymous') FROM survey.versions v
                        WHERE v.survey_id = k.survey_id AND v.state = 'published'
                        ORDER BY v.no DESC LIMIT 1), 'named') <> 'named' AS anonim
        FROM dist.automation_rules k
        JOIN iam.users u ON u.id = k.owner_id
        LEFT JOIN survey.surveys s ON s.id = k.survey_id AND s.deleted_at IS NULL
       WHERE k.tenant_id = ${tenantId}::bigint AND k.event_type = ${eventType} AND k.status IN ('active', 'paused')
         AND (${sadeceKural ?? null}::bigint IS NULL OR k.id = ${sadeceKural ?? null}::bigint)
       ORDER BY k.id
    `.execute(this.db);
    return rows.map((r) => ({ ...r, config: kuralNormalle(r.config) }));
  }

  /** Kural sahibi yetkisini yitirdi: kural duraklatılır (sürdürmede yine denetlenir). */
  /** Sistem duraklatması (sahip yetkisiz): sebep permission, kim boş. Durum değiştiyse true. */
  async pauseRule(trx: Kysely<DB>, ruleId: string): Promise<boolean> {
    const r = await sql`
      UPDATE dist.automation_rules
         SET status = 'paused', pause_reason = 'permission', paused_by = NULL, paused_at = now(), updated_at = now()
       WHERE id = ${ruleId}::bigint AND status = 'active'
    `.execute(trx);
    return Number(r.numAffectedRows ?? 0) === 1;
  }

  /** Telefonla kişi (kör indeks). */
  async personByPhone(
    trx: Kysely<DB>,
    tenantId: string,
    bidx: Buffer,
  ): Promise<Kisi | null> {
    const { rows } = await sql<Kisi>`
      SELECT p.id::text AS id, p.sms_ok, p.wa_ok, p.email_ok, (p.email_bidx IS NOT NULL) AS has_email,
             (p.status = 'active') AS active, p.first_name, p.last_name,
             p.unit_id::text AS unit_id, cu.path::text AS unit_path,
             coalesce(ARRAY(SELECT r.code FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id
                             WHERE pr.person_id = p.id), '{}') AS roles
        FROM people.persons p JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint AND p.phone_bidx = ${bidx} AND p.purged_at IS NULL
       ORDER BY (p.status = 'active') DESC, p.id LIMIT 1
    `.execute(trx);
    return rows[0] ?? null;
  }

  /** Olaydan müşteri oluşturur (kural "sistemde yoksa oluştur" diyorsa). Birim: bayi, yoksa kök birim. */
  async createCustomer(trx: Kysely<DB>, e: OlayKaydi): Promise<Kisi> {
    const [ad, ...soy] =
      e.name && e.name !== '—' ? e.name.trim().split(/\s+/) : ['Müşteri'];
    const { rows } = await sql<{
      id: string;
      unit_id: string;
      unit_path: string;
    }>`
      WITH birim AS (
        SELECT id, path FROM org.units
         WHERE tenant_id = ${e.tenant_id}::bigint
           AND (id = ${e.dealer_unit_id}::bigint OR (${e.dealer_unit_id}::bigint IS NULL AND parent_id IS NULL))
         ORDER BY (id = ${e.dealer_unit_id}::bigint) DESC NULLS LAST, id LIMIT 1),
      kisi AS (
        INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4, source)
        SELECT ${e.tenant_id}::bigint, ${ad ?? 'Müşteri'}, ${soy.join(' ') || '—'}, b.id, ${e.phone_enc}, ${e.phone_bidx},
               ${e.phone_last4}, 'excel'
          FROM birim b
        RETURNING id, unit_id)
      SELECT k.id::text AS id, k.unit_id::text AS unit_id, b.path::text AS unit_path FROM kisi k JOIN birim b ON b.id = k.unit_id
    `.execute(trx);
    const p = rows[0]!;
    await sql`
      INSERT INTO people.person_roles (person_id, role_id)
      SELECT ${p.id}::bigint, id FROM people.roles WHERE tenant_id = ${e.tenant_id}::bigint AND code = 'customer'
    `.execute(trx);
    return {
      id: p.id,
      sms_ok: true,
      wa_ok: false,
      email_ok: true,
      has_email: false,
      active: true,
      first_name: ad ?? 'Müşteri',
      last_name: soy.join(' ') || '—',
      unit_id: p.unit_id,
      unit_path: p.unit_path,
      roles: ['customer'],
    };
  }

  /** Birim yolları (kuralın birim süzgeci için). Yalnız kuralın kurumundaki birimler (yollar kurumlar arası çakışabilir). */
  async unitPaths(tenantId: string, ids: readonly string[]): Promise<string[]> {
    const temiz = ids.filter((u) => /^\d{1,18}$/.test(u));
    if (!temiz.length) return [];
    const { rows } = await sql<{
      p: string;
    }>`SELECT path::text AS p FROM org.units WHERE tenant_id = ${tenantId}::bigint AND id = ANY(${temiz}::bigint[])`.execute(
      this.db,
    );
    return rows.map((r) => r.p);
  }

  /** Bu kuraldan aynı kişiye son N günde planlanmış davet var mı (sıklık sınırı). */
  async recentFromRule(
    trx: Kysely<DB>,
    ruleId: string,
    personId: string,
    gun: number,
  ): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM dist.automation_runs r
        JOIN dist.invitations i ON i.wave_id = r.wave_id AND i.person_id = r.person_id
       WHERE r.rule_id = ${ruleId}::bigint AND r.person_id = ${personId}::bigint
         AND r.skip_reason IS NULL AND r.created_at > now() - make_interval(days => ${gun})
         AND NOT ${HIC_ULASMADI} LIMIT 1
    `.execute(trx);
    return rows.length > 0;
  }

  /**
   * Kişi son N günde (herhangi bir gönderimden) anket daveti aldı mı. K7: davet mesajlarının
   * HEPSİ başarısız olduysa (kişiye hiç ulaşmadı) sayılmaz.
   */
  async recentAny(
    trx: Kysely<DB>,
    personId: string,
    gun: number,
  ): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM dist.invitations i JOIN dist.waves w ON w.id = i.wave_id
       WHERE i.person_id = ${personId}::bigint AND w.state <> 'draft'
         AND coalesce(w.opens_at, w.created_at) > now() - make_interval(days => ${gun})
         AND NOT ${HIC_ULASMADI} LIMIT 1
    `.execute(trx);
    return rows.length > 0;
  }

  /**
   * Bu kişinin bu olaydan ÖNCE aynı türde kaç olayı var (K17: kaçıncı tekrar). Sıra olay tarihine
   * göre; aynı gün içinde kayıt sırasına göre. Test olayları sayılmaz.
   */
  async previousCount(
    trx: Kysely<DB>,
    e: OlayKaydi,
    o: { withinDays: number | null; sameCategory: boolean },
  ): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM dist.automation_events x
       WHERE x.tenant_id = ${e.tenant_id}::bigint AND x.event_type = ${e.event_type}
         AND x.phone_bidx = ${e.phone_bidx} AND x.source <> 'test' AND x.id <> ${e.id}::bigint
         AND (x.occurred_on < ${e.occurred_on}::date OR (x.occurred_on = ${e.occurred_on}::date AND x.id < ${e.id}::bigint))
         AND (${o.withinDays}::int IS NULL OR x.occurred_on >= ${e.occurred_on}::date - ${o.withinDays}::int)
         AND (NOT ${o.sameCategory} OR x.category IS NOT DISTINCT FROM ${e.category})
    `.execute(trx);
    return rows[0]?.n ?? 0;
  }

  async skip(
    trx: Kysely<DB>,
    ruleId: string,
    eventId: string,
    personId: string | null,
    sebep: string,
  ): Promise<void> {
    await sql`
      INSERT INTO dist.automation_runs (rule_id, event_id, person_id, skip_reason)
      VALUES (${ruleId}::bigint, ${eventId}::bigint, ${personId}::bigint, ${sebep})
      ON CONFLICT (rule_id, event_id) DO NOTHING
    `.execute(trx);
  }

  /** Tek kişilik, isimli gönderim + davet + çalıştırma kaydı. Başlatmayı zamanlayıcı yapar. */
  async plan(
    trx: Kysely<DB>,
    v: {
      k: IslenecekKural;
      tenantId: string;
      eventId: string;
      kisi: Kisi;
      opens: Date;
      closes: Date;
    },
  ): Promise<void> {
    const c = v.k.config;
    const sms = c.channels.includes('sms');
    const wa = c.channels.includes('whatsapp');
    const em = c.channels.includes('email');
    // Anonimde hatırlatma yok (elle anonim gönderimle aynı: kimin yanıtlamadığı belli olmasın)
    const hatirlat = c.reminder.enabled && !v.k.anonim;
    // Kuralda düzenlenen e-posta metni (yalnız e-posta kanalıyla); yoksa şablon kullanılır
    const epMetin = em ? epostaMetni(c.emailSubject, c.emailBody) : null;
    const { rows } = await sql<{ id: string }>`
      INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, audience_def, recipient_ct,
                              channel_order, send_mode, wa_template_id, email_template_id, email_subject, email_body, opens_at, closes_at,
                              reminder_every_days, reminder_max, state,
                              takeover_policy, single_device, sms_text, created_by, automation_rule_id)
      VALUES (${v.tenantId}::bigint, ${v.k.survey_id}::bigint, ${v.k.version_id}::bigint, ${c.name}, ${v.k.anonim ? 'anonymous' : 'named'}::survey.privacy_mode, 5,
              ${JSON.stringify({ automation: v.k.id, event: v.eventId })}::jsonb, 1, ${siraSec(c.channels)}::text[],
              ${c.channels.length > 1 ? c.sendMode : 'sequential'}, ${wa ? c.waTemplateId || null : null}::bigint,
              ${em ? c.emailTemplateId || null : null}::bigint, ${epMetin?.subject ?? null}, ${epMetin?.body ?? null},
              ${v.opens}, ${v.closes},
              ${hatirlat ? c.reminder.afterDays : null}, ${hatirlat ? 1 : 0}, 'scheduled',
              'otp', true, ${sms ? c.smsText : null}, ${v.k.owner_id}::bigint, ${v.k.id}::bigint)
      RETURNING id::text AS id
    `.execute(trx);
    const dalga = rows[0]!.id;
    // Kişi önce kilitlenir, rol ondan sonra okunur (elle gönderimle aynı kural, bkz. waves.repository).
    await sql`SELECT 1 FROM people.persons WHERE id = ${v.kisi.id}::bigint FOR SHARE`.execute(
      trx,
    );
    await sql`
      INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
      VALUES (${dalga}::bigint, ${v.kisi.id}::bigint,
              sha256(convert_to('yer-tutucu:' || ${dalga} || ':' || gen_random_uuid(), 'UTF8')),
              ${v.kisi.unit_id}::bigint, ${v.kisi.unit_path}::ltree, people.primary_role(${v.kisi.id}::bigint))
    `.execute(trx);
    await sql`
      INSERT INTO dist.automation_runs (rule_id, event_id, person_id, wave_id, planned_at)
      VALUES (${v.k.id}::bigint, ${v.eventId}::bigint, ${v.kisi.id}::bigint, ${dalga}::bigint, ${v.opens})
    `.execute(trx);
  }
}
