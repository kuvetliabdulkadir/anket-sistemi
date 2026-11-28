// Kitle hesabının SQL'i. Her kaynak (herkes, birim, bayi, grup, kişi) ayrı bir SELECT; hepsi
// UNION ALL ile tek sorguda gelir, birleştirme lib/audience.ts'te.
//
// Her kaynakta iki kural sabit: kişi AKTİF ve yöneticinin KAPSAMINDA (kişinin birimi kapsamda).
// Kapsam dışı biri id'si bilinerek de kitleye sokulamaz.
//
// Bayi: birim türü is_dealer olan birim ve altı. "customers" = müşteri rolü, "employees" = paydaş
// rolü (bayi çalışanları; sahte API ile aynı eşleme).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { kapsamSql, kisiKapsamSql } from '../../auth/lib/scope-sql.js';
import type { Scope } from '../../auth/lib/scope.js';
import { rulesOf } from '../../groups/lib/group-rules.js';
import { GroupsRepository } from '../../groups/repositories/groups.repository.js';
import type { AudienceSpec, ScopeUnit, SourceKey } from '../dispatch.types.js';
import type { KaynakSatiri, KitleKisisi } from '../lib/audience.js';

interface GrupSatiri {
  id: string;
  name: string;
  is_dynamic: boolean;
  rule: unknown;
}

/** Davet açarken gereken kişi bilgisi (birim ve rol anlık görüntüsü). */
export interface DavetKisisi extends KitleKisisi {
  unitId: string;
  unitPath: string;
  role: string;
  phoneBidx: Buffer | null;
}

@Injectable()
export class AudienceRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly groups: GroupsRepository,
  ) {}

  /** Kapsamdaki birimler: tür (şirket içi / bölge / bayi) ve doğrudan bağlı aktif kişi sayısı. */
  async scopeUnits(
    tenantId: string,
    scope: Scope,
  ): Promise<(ScopeUnit & { rawParent: string | null })[]> {
    const { rows } = await sql<ScopeUnit & { rawParent: string | null }>`
      SELECT u.id::text AS id, u.name, u.parent_id::text AS "rawParent", NULL AS "parentId",
             CASE WHEN EXISTS (SELECT 1 FROM org.units d JOIN org.unit_types dt ON dt.id = d.type_id
                                WHERE dt.is_dealer AND d.tenant_id = u.tenant_id AND u.path <@ d.path)
                    THEN 'dealer'
                  WHEN ut.code = 'region' THEN 'region'
                  ELSE 'org' END AS kind,
             (SELECT count(*) FROM people.persons p
               WHERE p.unit_id = u.id AND p.status = 'active')::int AS people
        FROM org.units u
        JOIN org.unit_types ut ON ut.id = u.type_id
       WHERE u.tenant_id = ${tenantId}::bigint AND u.status = 'active' AND ${kapsamSql(scope, 'u.path')}
       ORDER BY u.path
    `.execute(this.db);
    return rows;
  }

  /** Kurumun aktif grupları (üye sayısı serviste, kapsamla). */
  async activeGroups(tenantId: string): Promise<GrupSatiri[]> {
    const { rows } = await sql<GrupSatiri>`
      SELECT id::text AS id, name, is_dynamic, rule FROM people.groups
       WHERE tenant_id = ${tenantId}::bigint AND status = 'active'
       ORDER BY lower(name)
    `.execute(this.db);
    return rows;
  }

  /** Kapsamdaki aktif kişi sayısı ve rol başına sayı. */
  async counts(
    tenantId: string,
    scope: Scope,
  ): Promise<{ total: number; byType: Record<string, number> }> {
    const kapsam = kisiKapsamSql(scope);
    const { rows } = await sql<{ code: string | null; n: number }>`
      SELECT r.code, count(DISTINCT p.id)::int AS n
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
        LEFT JOIN people.person_roles pr ON pr.person_id = p.id
        LEFT JOIN people.roles r ON r.id = pr.role_id
       WHERE p.tenant_id = ${tenantId}::bigint AND p.status = 'active' AND ${kapsam}
       GROUP BY ROLLUP (r.code)
    `.execute(this.db);
    const byType: Record<string, number> = {};
    let total = 0;
    for (const r of rows) {
      // ROLLUP'ın toplam satırı code = NULL ve sayısı tekil kişi.
      if (r.code === null) total = r.n;
      else byType[r.code] = r.n;
    }
    return { total, byType };
  }

  /** Grubun koşulu: statikte üye tablosu, dinamikte kural. */
  private grupKosulu(tenantId: string, g: GrupSatiri): RawBuilder<unknown> {
    return g.is_dynamic
      ? this.groups.ruleFragment(tenantId, rulesOf(g))
      : sql`EXISTS (SELECT 1 FROM people.group_members gm WHERE gm.group_id = ${g.id}::bigint AND gm.person_id = p.id)`;
  }

  private async gruplar(
    tenantId: string,
    ids: readonly string[],
  ): Promise<GrupSatiri[]> {
    if (!ids.length) return [];
    const { rows } = await sql<GrupSatiri>`
      SELECT id::text AS id, name, is_dynamic, rule FROM people.groups
       WHERE tenant_id = ${tenantId}::bigint AND status = 'active' AND id = ANY(${ids}::bigint[])
    `.execute(this.db);
    return rows;
  }

  /** Kitle tanımındaki her kaynağın kişileri (rol süzgeci uygulanmış). */
  async sources(
    tenantId: string,
    scope: Scope,
    spec: AudienceSpec,
  ): Promise<KaynakSatiri[]> {
    const parca = (
      key: SourceKey,
      ref: string,
      label: RawBuilder<unknown> | string,
      kosul: RawBuilder<unknown>,
    ) =>
      sql`SELECT ${key}::text AS key, ${ref}::text AS ref, (${label})::text AS label, p.id::text AS "personId"
            FROM people.persons p JOIN org.units cu ON cu.id = p.unit_id
           WHERE p.tenant_id = ${tenantId}::bigint AND p.status = 'active' AND ${kisiKapsamSql(scope)}
             AND ${this.rolKosulu(spec.types)} AND ${kosul}`;
    const birimYolu = (id: string) =>
      sql`(SELECT su.path FROM org.units su WHERE su.id = ${id}::bigint AND su.tenant_id = ${tenantId}::bigint)`;
    const birimAdi = (id: string) =>
      sql`(SELECT su.name FROM org.units su WHERE su.id = ${id}::bigint AND su.tenant_id = ${tenantId}::bigint)`;

    const parcalar: RawBuilder<unknown>[] = [];
    if (spec.everyone) parcalar.push(parca('everyone', '', '', sql`TRUE`));
    for (const id of spec.units) {
      const kosul = spec.withChildren
        ? sql`cu.path <@ ${birimYolu(id)}`
        : sql`p.unit_id = ${id}::bigint`;
      parcalar.push(parca('units', id, birimAdi(id), kosul));
    }
    const bayiRolu =
      spec.dealerMode === 'customers' ? 'customer' : 'stakeholder';
    for (const id of spec.dealers) {
      parcalar.push(
        parca(
          'dealers',
          id,
          birimAdi(id),
          sql`cu.path <@ ${birimYolu(id)} AND ${this.rolKosulu([bayiRolu])}`,
        ),
      );
    }
    for (const g of await this.gruplar(tenantId, spec.groups)) {
      parcalar.push(
        parca('groups', g.id, g.name, this.grupKosulu(tenantId, g)),
      );
    }
    if (spec.people.length)
      parcalar.push(
        parca('people', '', '', sql`p.id = ANY(${spec.people}::bigint[])`),
      );
    if (!parcalar.length) return [];

    const { rows } =
      await sql<KaynakSatiri>`${sql.join(parcalar, sql` UNION ALL `)}`.execute(
        this.db,
      );
    // Adı bulunamayan birim (başka kurumun ya da silinmiş) kaynağı boş gelir; etiket boş kalmasın.
    return rows.map((r) => ({ ...r, label: r.label ?? '' }));
  }

  /** Hariç tutulanlar: kişiler + hariç grupların üyeleri (kapsamdan bağımsız: hariç tutmak her zaman güvenli). */
  async excluded(tenantId: string, spec: AudienceSpec): Promise<Set<string>> {
    const out = new Set(spec.excludePeople);
    const gruplar = await this.gruplar(tenantId, spec.excludeGroups);
    if (gruplar.length) {
      const kosul = sql.join(
        gruplar.map((g) => sql`(${this.grupKosulu(tenantId, g)})`),
        sql` OR `,
      );
      const { rows } = await sql<{ id: string }>`
        SELECT p.id::text AS id FROM people.persons p JOIN org.units cu ON cu.id = p.unit_id
         WHERE p.tenant_id = ${tenantId}::bigint AND (${kosul})
      `.execute(this.db);
      rows.forEach((r) => out.add(r.id));
    }
    return out;
  }

  /** Kitledeki kişilerin ulaşılabilirlik ve davet bilgisi. */
  async people(
    tenantId: string,
    ids: readonly string[],
  ): Promise<DavetKisisi[]> {
    if (!ids.length) return [];
    const { rows } = await sql<DavetKisisi>`
      SELECT p.id::text AS id, p.first_name || ' ' || p.last_name AS name,
             (p.phone_bidx IS NOT NULL) AS "hasPhone", p.sms_ok AS "smsOk", p.wa_ok AS "waOk",
             (p.email_bidx IS NOT NULL) AS "hasEmail", p.email_ok AS "emailOk",
             p.unit_id::text AS "unitId", cu.path::text AS "unitPath",
             people.primary_role(p.id) AS role, p.phone_bidx AS "phoneBidx"
        FROM unnest(${ids}::bigint[]) WITH ORDINALITY AS k(id, sira)
        JOIN people.persons p ON p.id = k.id
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
       ORDER BY k.sira
    `.execute(this.db);
    return rows;
  }

  private rolKosulu(roller: readonly string[]): RawBuilder<unknown> {
    if (!roller.length) return sql`TRUE`;
    return sql`EXISTS (SELECT 1 FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id
                        WHERE pr.person_id = p.id AND r.code = ANY(${roller}::text[]))`;
  }
}
