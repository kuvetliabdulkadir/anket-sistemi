// Aksiyon kuralı + yönlendirme SQL'i (göç 062). Yönlendirme satırları kuralla birlikte yazılır/okunur.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { Eslesme, Kosul, YolSatiri } from '../lib/action-routing.js';

export interface AksiyonKurali {
  id: string;
  surveyId: string;
  name: string;
  status: 'active' | 'paused';
  condition: Kosul;
  titleTpl: string;
  descTpl: string | null;
  priority: string;
  dueDays: number;
  routes: YolSatiri[];
}
/** Kuralsız otomatik aksiyon ayarı: eşik 0-10, toplu için en az cevap (>=5) */
export interface OtomatikAyar { enabled: boolean; threshold: number; minN: number }
export function otomatikTemizle(h: Partial<OtomatikAyar> | null | undefined): OtomatikAyar {
  const t = Number(h?.threshold);
  const n = Number(h?.minN);
  return {
    enabled: h?.enabled === true,
    threshold: Number.isFinite(t) && t >= 0 && t <= 10 ? t : 6,
    minN: Number.isInteger(n) && n >= 5 && n <= 10000 ? n : 10,
  };
}
export interface KuralYazimi {
  surveyId: string;
  name: string;
  status: 'active' | 'paused';
  condition: Kosul;
  titleTpl: string;
  descTpl: string | null;
  priority: string;
  dueDays: number;
  routes: YolSatiri[];
}

interface KuralHam {
  id: string; survey_id: string; name: string; status: 'active' | 'paused'; condition: Kosul;
  title_tpl: string; desc_tpl: string | null; priority: string; due_days: number;
}
interface YolHam {
  rule_id: string; position: number; match: Eslesme; target_kind: YolSatiri['targetKind'];
  target_user_id: string | null; target_unit_id: string | null; target_field: string | null;
}

@Injectable()
export class ActionRulesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async list(tenantId: string, id?: string): Promise<AksiyonKurali[]> {
    const { rows } = await sql<KuralHam>`
      SELECT id::text AS id, survey_id::text AS survey_id, name, status, condition, title_tpl, desc_tpl,
             priority::text AS priority, due_days
        FROM dist.action_rules
       WHERE tenant_id = ${tenantId}::bigint AND (${id ?? null}::bigint IS NULL OR id = ${id ?? null}::bigint)
       ORDER BY id
    `.execute(this.db);
    if (!rows.length) return [];
    const { rows: yollar } = await sql<YolHam>`
      SELECT rule_id::text AS rule_id, position, match, target_kind, target_user_id::text AS target_user_id,
             target_unit_id::text AS target_unit_id, target_field
        FROM dist.action_routes WHERE rule_id = ANY(${rows.map((r) => r.id)}::bigint[]) ORDER BY rule_id, position
    `.execute(this.db);
    return rows.map((r) => ({
      id: r.id, surveyId: r.survey_id, name: r.name, status: r.status, condition: r.condition,
      titleTpl: r.title_tpl, descTpl: r.desc_tpl, priority: r.priority, dueDays: r.due_days,
      routes: yollar.filter((y) => y.rule_id === r.id).map((y) => ({
        position: y.position, match: y.match, targetKind: y.target_kind, targetUserId: y.target_user_id,
        targetUnitId: y.target_unit_id, targetField: y.target_field,
      })),
    }));
  }

  async nameTaken(tenantId: string, name: string, exceptId: string | null): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM dist.action_rules WHERE tenant_id = ${tenantId}::bigint AND lower(name) = lower(${name})
         AND (${exceptId}::bigint IS NULL OR id <> ${exceptId}::bigint) LIMIT 1
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Anket kuruma ait mi */
  async surveyOk(tenantId: string, surveyId: string): Promise<boolean> {
    const { rows } = await sql`SELECT 1 FROM survey.surveys WHERE id = ${surveyId}::bigint AND tenant_id = ${tenantId}::bigint`.execute(this.db);
    return rows.length > 0;
  }
  /** Verilen kullanıcıların hepsi kurumda aktif mi */
  async usersOk(tenantId: string, ids: string[]): Promise<boolean> {
    if (!ids.length) return true;
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM iam.users WHERE tenant_id = ${tenantId}::bigint AND status = 'active'
         AND id = ANY(${ids}::bigint[])
    `.execute(this.db);
    return rows[0].n === new Set(ids).size;
  }
  /** Verilen birimlerin hepsi kurumda mı */
  async unitsOk(tenantId: string, ids: string[]): Promise<boolean> {
    if (!ids.length) return true;
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM org.units WHERE tenant_id = ${tenantId}::bigint AND id = ANY(${ids}::bigint[])
    `.execute(this.db);
    return rows[0].n === new Set(ids).size;
  }

  async insert(trx: Kysely<DB>, tenantId: string, userId: string, v: KuralYazimi): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO dist.action_rules (tenant_id, survey_id, name, status, condition, title_tpl, desc_tpl, priority, due_days, created_by)
      VALUES (${tenantId}::bigint, ${v.surveyId}::bigint, ${v.name}, ${v.status}, ${JSON.stringify(v.condition)}::jsonb,
              ${v.titleTpl}, ${v.descTpl}, ${v.priority}::act.priority, ${v.dueDays}, ${userId}::bigint)
      RETURNING id::text AS id
    `.execute(trx);
    await this.yollariYaz(trx, rows[0].id, v.routes);
    return rows[0].id;
  }

  async update(trx: Kysely<DB>, tenantId: string, id: string, v: KuralYazimi): Promise<void> {
    await sql`
      UPDATE dist.action_rules SET survey_id = ${v.surveyId}::bigint, name = ${v.name}, status = ${v.status},
             condition = ${JSON.stringify(v.condition)}::jsonb, title_tpl = ${v.titleTpl}, desc_tpl = ${v.descTpl},
             priority = ${v.priority}::act.priority, due_days = ${v.dueDays}, updated_at = now()
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(trx);
    await sql`DELETE FROM dist.action_routes WHERE rule_id = ${id}::bigint`.execute(trx);
    await this.yollariYaz(trx, id, v.routes);
  }

  private async yollariYaz(trx: Kysely<DB>, ruleId: string, yollar: YolSatiri[]): Promise<void> {
    for (const [i, y] of yollar.entries())
      await sql`
        INSERT INTO dist.action_routes (rule_id, position, match, target_kind, target_user_id, target_unit_id, target_field)
        VALUES (${ruleId}::bigint, ${i + 1}, ${JSON.stringify(y.match)}::jsonb, ${y.targetKind},
                ${y.targetUserId}::bigint, ${y.targetUnitId}::bigint, ${y.targetField})
      `.execute(trx);
  }

  async remove(trx: Kysely<DB>, tenantId: string, id: string): Promise<void> {
    await sql`DELETE FROM dist.action_rules WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint`.execute(trx);
  }

  /**
   * Birimin yöneticisi: birimi kapsayan, aktif, 'action.manage' iznine sahip rol atamasındaki kullanıcı.
   * En derin kapsam kazanır; eşitlikte en eski atama. Bulunamazsa null.
   */
  async yoneticiBul(tenantId: string, unitId: string): Promise<string | null> {
    const { rows } = await sql<{ user_id: string }>`
      SELECT ra.user_id::text AS user_id
        FROM org.units un
        JOIN iam.role_assignments ra ON ra.unit_path IS NOT NULL
         AND (un.path <@ ra.unit_path AND (ra.include_descendants OR un.path = ra.unit_path))
        JOIN iam.users u ON u.id = ra.user_id AND u.tenant_id = un.tenant_id AND u.status = 'active'
        JOIN iam.roles r ON r.id = ra.role_id AND r.status = 'active'
        JOIN iam.role_permissions rp ON rp.role_id = r.id
        JOIN iam.permissions p ON p.id = rp.permission_id AND p.name = 'action.manage'
       WHERE un.id = ${unitId}::bigint AND un.tenant_id = ${tenantId}::bigint
         AND (ra.expires_at IS NULL OR ra.expires_at > now())
       ORDER BY nlevel(ra.unit_path) DESC, ra.created_at, ra.id LIMIT 1
    `.execute(this.db);
    return rows[0]?.user_id ?? null;
  }

  /** Ankete bağlı aktif aksiyon kuralları */
  async aktifler(tenantId: string, surveyId: string): Promise<AksiyonKurali[]> {
    return (await this.list(tenantId)).filter((r) => r.surveyId === surveyId && r.status === 'active');
  }

  /** Davetin kişisine ait olay alanları (otomatik gönderimde olay → çalıştırma → gönderim bağından) */
  async olayAlanlari(waveId: string, personId: string): Promise<Record<string, unknown>> {
    const { rows } = await sql<{ attributes: Record<string, unknown> }>`
      SELECT e.attributes FROM dist.automation_runs r JOIN dist.automation_events e ON e.id = r.event_id
       WHERE r.wave_id = ${waveId}::bigint AND r.person_id = ${personId}::bigint LIMIT 1
    `.execute(this.db);
    return rows[0]?.attributes ?? {};
  }

  /** Birim kimliği → ltree yolu (eşleşme için) */
  async birimYollari(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const { rows } = await sql<{ id: string; path: string }>`
      SELECT id::text AS id, path::text AS path FROM org.units
       WHERE tenant_id = ${tenantId}::bigint AND id = ANY(${ids}::bigint[])
    `.execute(this.db);
    return new Map(rows.map((r) => [r.id, r.path]));
  }

  /** E-postası verilen aktif kullanıcı (field_person hedefi) */
  async kullaniciEposta(tenantId: string, eposta: string): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      SELECT id::text AS id FROM iam.users
       WHERE tenant_id = ${tenantId}::bigint AND status = 'active' AND lower(email) = lower(${eposta.trim()}) LIMIT 1
    `.execute(this.db);
    return rows[0]?.id ?? null;
  }

  /** Toplu tetikleyici: rapor kuralı olan aktif anketler (kurum + anket + kural) */
  async raporKurallari(kiraci: string | null): Promise<(AksiyonKurali & { tenantId: string })[]> {
    const { rows } = await sql<{ tenant_id: string }>`
      SELECT DISTINCT tenant_id::text AS tenant_id FROM dist.action_rules
       WHERE status = 'active' AND condition->>'kind' = 'report_low_score'
         AND (${kiraci}::bigint IS NULL OR tenant_id = ${kiraci}::bigint)
    `.execute(this.db);
    const hepsi: (AksiyonKurali & { tenantId: string })[] = [];
    for (const r of rows)
      for (const k of await this.list(r.tenant_id))
        if (k.status === 'active' && k.condition.kind === 'report_low_score') hepsi.push({ ...k, tenantId: r.tenant_id });
    return hepsi;
  }

  /** Anketin cevap gelmiş en son gönderimi (testsiz cevap şartı) */
  async sonDalga(surveyId: string): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      SELECT w.id::text AS id FROM dist.waves w
       WHERE w.survey_id = ${surveyId}::bigint AND EXISTS (
         SELECT 1 FROM resp.responses r WHERE r.wave_id = w.id AND NOT r.is_test)
       ORDER BY w.opens_at DESC NULLS LAST, w.id DESC LIMIT 1
    `.execute(this.db);
    return rows[0]?.id ?? null;
  }

  /** Gönderimde cevabı olan birimler ve altlarındaki tüm üst birimler (alt ağaç toplamı için) */
  async cevapliBirimler(tenantId: string, waveIds: string[]): Promise<{ id: string; path: string; name: string }[]> {
    const { rows } = await sql<{ id: string; path: string; name: string }>`
      SELECT u.id::text AS id, u.path::text AS path, u.name FROM org.units u
       WHERE u.tenant_id = ${tenantId}::bigint AND EXISTS (
         SELECT 1 FROM resp.responses r WHERE r.wave_id = ANY(${waveIds}::bigint[]) AND NOT r.is_test AND r.unit_path <@ u.path)
       ORDER BY u.path
    `.execute(this.db);
    return rows;
  }

  /** Birim puanından aksiyon açar; aynı kural+birim için açık aksiyon varsa null */
  async aksiyonAcBirim(v: {
    tenantId: string; ownerId: string; title: string; description: string | null; unitId: string;
    waveId: string; surveyId: string; priority: string; dueDays: number; ruleId: string;
    lineage: string; baseline: { score: number; n: number };
  }): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO act.actions (tenant_id, title, description, owner_id, unit_id, wave_id, survey_id, priority, due_on,
                               created_by, source, rule_id, source_unit_id, question_lineage_id, baseline)
      VALUES (${v.tenantId}::bigint, ${v.title}, ${v.description}, ${v.ownerId}::bigint, ${v.unitId}::bigint,
              ${v.waveId}::bigint, ${v.surveyId}::bigint, ${v.priority}::act.priority,
              (now() AT TIME ZONE 'Europe/Istanbul')::date + ${v.dueDays}::int,
              ${v.ownerId}::bigint, 'rule', ${v.ruleId}::bigint, ${v.unitId}::bigint, ${v.lineage}::uuid,
              ${JSON.stringify(v.baseline)}::jsonb)
      ON CONFLICT DO NOTHING
      RETURNING id::text AS id
    `.execute(this.db);
    return rows[0]?.id ?? null;
  }

  /** Kuraldan aksiyon açar; aynı davetten aynı kural için varsa null (tekrar) */
  async aksiyonAc(v: {
    tenantId: string; ownerId: string; title: string; description: string | null; unitId: string | null;
    waveId: string; surveyId: string; priority: string; dueDays: number; ruleId: string; invitationId: string;
  }): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO act.actions (tenant_id, title, description, owner_id, unit_id, wave_id, survey_id, priority, due_on,
                               created_by, source, rule_id, source_invitation_id)
      VALUES (${v.tenantId}::bigint, ${v.title}, ${v.description}, ${v.ownerId}::bigint, ${v.unitId}::bigint,
              ${v.waveId}::bigint, ${v.surveyId}::bigint, ${v.priority}::act.priority,
              (now() AT TIME ZONE 'Europe/Istanbul')::date + ${v.dueDays}::int,
              ${v.ownerId}::bigint, 'rule', ${v.ruleId}::bigint, ${v.invitationId}::bigint)
      ON CONFLICT DO NOTHING
      RETURNING id::text AS id
    `.execute(this.db);
    return rows[0]?.id ?? null;
  }

  // --- Kuralsız otomatik aksiyon (göç 067) ---

  /** Kurumun otomatik aksiyon ayarı (sys.settings 'actions.auto'); yoksa kapalı. */
  async otomatikAyar(tenantId: string): Promise<OtomatikAyar> {
    const { rows } = await sql<{ value: Partial<OtomatikAyar> | null }>`
      SELECT value FROM sys.settings WHERE tenant_id = ${tenantId}::bigint AND key = 'actions.auto'
    `.execute(this.db);
    return otomatikTemizle(rows[0]?.value);
  }

  async otomatikKaydet(trx: Kysely<DB>, tenantId: string, v: OtomatikAyar): Promise<void> {
    await sql`
      INSERT INTO sys.settings (tenant_id, key, value) VALUES (${tenantId}::bigint, 'actions.auto', ${JSON.stringify(v)}::jsonb)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value
    `.execute(trx);
  }

  /** Otomatik aksiyonu açık kurumlar */
  async otomatikKurumlar(kiraci: string | null): Promise<{ tenantId: string; ayar: OtomatikAyar }[]> {
    const { rows } = await sql<{ tenant_id: string; value: Partial<OtomatikAyar> }>`
      SELECT tenant_id::text AS tenant_id, value FROM sys.settings
       WHERE key = 'actions.auto' AND value->>'enabled' = 'true' AND (${kiraci}::bigint IS NULL OR tenant_id = ${kiraci}::bigint)
    `.execute(this.db);
    return rows.map((r) => ({ tenantId: r.tenant_id, ayar: otomatikTemizle(r.value) }));
  }

  /** Ankette elle yazılmış aktif kural var mı (varsa otomatik mod o ankete karışmaz) */
  async elleKuralVar(tenantId: string, surveyId: string): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM dist.action_rules WHERE tenant_id = ${tenantId}::bigint AND survey_id = ${surveyId}::bigint AND status = 'active' LIMIT 1
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Anketin adı ve sahibi (yedek sorumlu = anketi oluşturan) */
  async anketBilgisi(tenantId: string, surveyId: string): Promise<{ title: string; ownerId: string } | null> {
    const { rows } = await sql<{ title: string; owner_id: string }>`
      SELECT title, owner_id::text AS owner_id FROM survey.surveys WHERE tenant_id = ${tenantId}::bigint AND id = ${surveyId}::bigint
    `.execute(this.db);
    return rows[0] ? { title: rows[0].title, ownerId: rows[0].owner_id } : null;
  }

  /** Son 2 günde yeni cevap gelmiş anketler (toplu taramanın adayları) */
  async yeniCevapliAnketler(tenantId: string): Promise<string[]> {
    const { rows } = await sql<{ id: string }>`
      SELECT DISTINCT w.survey_id::text AS id FROM resp.responses r JOIN dist.waves w ON w.id = r.wave_id
       WHERE r.tenant_id = ${tenantId}::bigint AND NOT r.is_test AND r.submitted_on >= (now() AT TIME ZONE 'Europe/Istanbul')::date - 2
    `.execute(this.db);
    return rows.map((r) => r.id);
  }

  /** Gönderimin sürümündeki sayısal (puanlanabilir) soru kökleri */
  async puanSorulari(waveId: string): Promise<string[]> {
    const { rows } = await sql<{ lineage: string }>`
      SELECT DISTINCT q.lineage_id::text AS lineage FROM survey.questions q
        JOIN dist.waves w ON w.version_id = q.version_id
       WHERE w.id = ${waveId}::bigint AND q.type::text IN ('nps', 'scale5', 'star')
    `.execute(this.db);
    return rows.map((r) => r.lineage);
  }

  /** Otomatik aksiyon açar; tekilleştirme indeksine takılırsa null */
  async aksiyonAcOtomatik(v: {
    tenantId: string; ownerId: string; title: string; description: string | null; unitId: string | null;
    waveId: string; surveyId: string; autoKind: 'low_score' | 'follow_up' | 'unit_low'; invitationId: string | null;
    lineage: string | null; baseline: { score: number; n: number } | null;
  }): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO act.actions (tenant_id, title, description, owner_id, unit_id, wave_id, survey_id, priority, due_on,
                               created_by, source, auto_kind, source_invitation_id, source_unit_id, question_lineage_id, baseline)
      VALUES (${v.tenantId}::bigint, ${v.title}, ${v.description}, ${v.ownerId}::bigint, ${v.unitId}::bigint,
              ${v.waveId}::bigint, ${v.surveyId}::bigint, 'medium', (now() AT TIME ZONE 'Europe/Istanbul')::date + 14,
              ${v.ownerId}::bigint, 'auto', ${v.autoKind}, ${v.invitationId}::bigint,
              ${v.autoKind === 'unit_low' ? v.unitId : null}::bigint, ${v.lineage}::uuid, ${v.baseline ? JSON.stringify(v.baseline) : null}::jsonb)
      ON CONFLICT DO NOTHING
      RETURNING id::text AS id
    `.execute(this.db);
    return rows[0]?.id ?? null;
  }

  // --- Tetikleyici yeniden denemesi (göç 071) ---

  /** Zamanı gelmiş, deneme hakkı bitmemiş satırlar (en eski önce) */
  async tekrarBekleyenler(kiraci: string | null, sinir = 50): Promise<{ invitationId: string; attempts: number; context: unknown }[]> {
    const { rows } = await sql<{ invitation_id: string; attempts: number; context: unknown }>`
      SELECT invitation_id::text AS invitation_id, attempts, context FROM act.trigger_retries
       WHERE attempts < ${TEKRAR_SINIRI} AND next_try_at <= now()
         AND (${kiraci}::bigint IS NULL OR tenant_id = ${kiraci}::bigint)
       ORDER BY next_try_at LIMIT ${sinir}
    `.execute(this.db);
    return rows.map((r) => ({ invitationId: r.invitation_id, attempts: r.attempts, context: r.context }));
  }

  async tekrarSil(invitationId: string): Promise<void> {
    await sql`DELETE FROM act.trigger_retries WHERE invitation_id = ${invitationId}::bigint`.execute(this.db);
  }

  /** Başarısız deneme: sayaç artar, bekleme katlanır (1, 2, 4 … en çok 64 dk) */
  async tekrarErtele(invitationId: string, mesaj: string): Promise<void> {
    await sql`
      UPDATE act.trigger_retries
         SET attempts = attempts + 1, last_error = ${mesaj.slice(0, 300)},
             next_try_at = now() + (interval '1 minute' * power(2, LEAST(attempts, 6)))
       WHERE invitation_id = ${invitationId}::bigint
    `.execute(this.db);
  }
}

/**
 * Bu kadar başarısız denemeden sonra satır bırakılır (last_error ile kalır, elle bakılabilir).
 * Sayaca İLK deneme de girer (cevaptan hemen sonraki anlık deneme): 8 deneme = 1 anlık + 7 zamanlayıcı.
 * Biten satırlar Pano > Sistem kartında sayılır; "Yeniden dene" sayacı sıfırlar.
 */
export const TEKRAR_SINIRI = 8;
