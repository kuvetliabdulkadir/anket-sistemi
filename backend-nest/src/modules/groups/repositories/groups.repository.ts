// Grup modülünün SQL'i. Kural (people.repository ile aynı): repository SQL bilir, HTTP bilmez.
//
// Kapsam: üye, bağlı olduğu birimin yolu (org.units.path) üzerinden süzülür. Kapsam dışı
// üye listelenmez; yalnız sayısı dönerek "grup aslında daha kalabalık" bilgisi verilir.
//
// Kural (dinamik grup) üç alanı tanır ve hepsinin karşılığı tek bir kişi satırında bulunur:
//   unit   -> kişinin birimi (under = birim ve altındakiler, ltree `<@`)
//   type   -> people.persons.type
//   source -> people.persons.source
// Değerler her zaman parametre olarak gider; SQL metnine hiçbir kullanıcı verisi gömülmez.
// Kimlik dizileri de parametre (${ids}::bigint[]); rakam dışı kimlik önceden atılır (sayisal).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type RawBuilder } from 'kysely';
import { KATLA_FROM, KATLA_TO } from '../../../common/text/text.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kisiKapsamSql } from '../../auth/lib/scope-sql.js';
import type { GroupKind, GroupRule } from '../groups.types.js';

/** Grup kaydının ham hâli (üye sayıları ayrı sorgulardan gelir). */
export interface GroupRow {
  id: string;
  name: string;
  description: string;
  is_dynamic: boolean;
  /** jsonb kolonu: {"all": [...]} ya da statik grupta null. */
  rule: unknown;
  created_by_name: string | null;
  last_used_at: Date | null;
  status: 'active' | 'passive';
  /**
   * Satır sürümü (Postgres xmin): aynı grubu iki yönetici aynı anda kaydederse
   * ikincisi 409 alır. Tabloda updated_at yok; yöneticilerde de aynı yol kullanıldı,
   * göç gerekmiyor. Sürücü bigint'i METİN veriyor, karşılaştırma Number() ile.
   */
  version: string;
}

/** Üye satırının ham hâli. */
export interface MemberRow {
  id: string;
  first_name: string;
  last_name: string;
  type: string;
  unit_name: string;
}

/** Bir grubun kapsam içi / kapsam dışı aktif üye sayısı. */
export interface MemberCount {
  inScope: number;
  outOfScope: number;
}

/** Grup kaydının yazılabilir alanları. */
export interface GroupWrite {
  name: string;
  description: string;
  kind: GroupKind;
  /** Dinamik grupta kural; statikte null yazılır (şemadaki CHECK böyle istiyor). */
  rules: GroupRule[] | null;
}

/** Ortak select listesi (liste ve detay aynı alanları döndürsün diye tek yerde). */
const GROUP_SELECT = sql`
  g.id::text AS id, g.name, g.description, g.is_dynamic, g.rule,
  u.name AS created_by_name, g.last_used_at, g.status,
  g.xmin::text::bigint AS version
`;

/**
 * Kural koşulunun baktığı kişi alanları. Varsayılan: tek kişi satırı (p + cu). Toplu sayım
 * aynı kuralı kişilerin bir kez okunmuş hâline (k) uygular; kural anlamı tek yerde kalır.
 */
interface KuralKolonlari {
  /** birim yolu (ltree) */
  path: RawBuilder<unknown>;
  /** kayıt kaynağı (metin) */
  source: RawBuilder<unknown>;
  /** kişinin rolleri arasında bu kod var mı */
  rolVar: (kod: string) => RawBuilder<unknown>;
}

const KISI_SATIRI: KuralKolonlari = {
  path: sql`cu.path`,
  source: sql`p.source::text`,
  rolVar: (kod) => sql`EXISTS (
          SELECT 1 FROM people.person_roles pr
            JOIN people.roles pr_r ON pr_r.id = pr.role_id
           WHERE pr.person_id = p.id AND pr_r.code = ${kod}
        )`,
};

/** Toplu sayımda kişilerin bir kez okunmuş hâli (ruleCounts'taki k). */
const OKUNMUS_KISI: KuralKolonlari = {
  path: sql`k.path`,
  source: sql`k.source`,
  rolVar: (kod) => sql`${kod} = ANY(k.roller)`,
};

/** Kural parametrelerinin ve sonuç kümesinin boyutunu sınırlayan parça büyüklüğü. */
const TOPLU_SAYIM_PARCA = 1000;

/** Yalnız rakamdan oluşan kimlikler; ::bigint dönüşümünü patlatacak değerler atılır. */
function sayisal(ids: readonly string[]): string[] {
  return ids.filter((x) => /^\d+$/.test(x));
}

@Injectable()
export class GroupsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /**
   * Kiracının tüm grupları. Gruplar azdır (onlarla ölçülür), bu yüzden sayfalama yok —
   * ekranın süzgeçleri de istemci tarafında çalışıyor.
   */
  async list(tenantId: string): Promise<GroupRow[]> {
    const { rows } = await sql<GroupRow>`
      SELECT ${GROUP_SELECT}
        FROM people.groups g
        LEFT JOIN iam.users u ON u.id = g.created_by
       WHERE g.tenant_id = ${tenantId}::bigint
       ORDER BY (g.status = 'active') DESC,
                translate(lower(g.name), ${KATLA_FROM}, ${KATLA_TO}),
                g.id
    `.execute(this.db);

    return rows;
  }

  /** Tek grup. Grup kaydı kapsamla süzülmez: kapsamı daraltan şey ÜYE listesidir. */
  /** `db` verilirse o bağlantıdan okur: kilitten sonra aynı transaction içinde sürüm denetimi için. */
  async findById(
    tenantId: string,
    id: string,
    db?: Kysely<DB>,
  ): Promise<GroupRow | null> {
    if (sayisal([id]).length === 0) return null;

    const { rows } = await sql<GroupRow>`
      SELECT ${GROUP_SELECT}
        FROM people.groups g
        LEFT JOIN iam.users u ON u.id = g.created_by
       WHERE g.tenant_id = ${tenantId}::bigint AND g.id = ${id}::bigint
    `.execute(db ?? this.db);

    return rows[0] ?? null;
  }

  /** Aynı adlı başka bir grup var mı (Türkçe harf duyarsız; pasif gruplar da sayılır). */
  async nameTaken(
    tenantId: string,
    name: string,
    exceptId?: string,
  ): Promise<boolean> {
    const haric =
      exceptId && sayisal([exceptId]).length > 0
        ? sql`AND g.id <> ${exceptId}::bigint`
        : sql``;

    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n
        FROM people.groups g
       WHERE g.tenant_id = ${tenantId}::bigint
         AND translate(lower(g.name), ${KATLA_FROM}, ${KATLA_TO})
           = translate(lower(${name}), ${KATLA_FROM}, ${KATLA_TO})
         ${haric}
    `.execute(this.db);

    return (rows[0]?.n ?? 0) > 0;
  }

  /**
   * Statik grupların üye sayıları tek sorguda. Grup başına ayrı sorgu atmamak için
   * hepsi birlikte gruplanır; sonuç grup kimliğine göre eşlenir.
   */
  async staticCounts(
    tenantId: string,
    groupIds: readonly string[],
    scope: Scope,
  ): Promise<Map<string, MemberCount>> {
    const sonuc = new Map<string, MemberCount>();
    const sayilar = sayisal(groupIds);
    if (sayilar.length === 0) return sonuc;

    const kapsam = this.scopeFragment(scope);
    const { rows } = await sql<{ group_id: string; ic: number; dis: number }>`
      SELECT gm.group_id::text AS group_id,
             count(*) FILTER (WHERE ${kapsam})::int       AS ic,
             count(*) FILTER (WHERE NOT (${kapsam}))::int AS dis
        FROM people.group_members gm
        JOIN people.persons p ON p.id = gm.person_id
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE gm.group_id = ANY(${sayilar}::bigint[])
         AND p.tenant_id = ${tenantId}::bigint
         AND p.status = 'active'
       GROUP BY gm.group_id
    `.execute(this.db);

    for (const r of rows) {
      sonuc.set(r.group_id, { inScope: r.ic, outOfScope: r.dis });
    }
    return sonuc;
  }

  /**
   * Dinamik bir grubun (ya da henüz kaydedilmemiş bir kuralın) üye sayıları.
   * Tek grup (detay, önizleme, kaydetme). Listede birçok grup için ruleCounts kullanılır.
   */
  async ruleCount(
    tenantId: string,
    rules: readonly GroupRule[],
    scope: Scope,
  ): Promise<MemberCount> {
    const kural = this.ruleFragment(tenantId, rules);
    const kapsam = this.scopeFragment(scope);

    const { rows } = await sql<{ ic: number; dis: number }>`
      SELECT count(*) FILTER (WHERE ${kapsam})::int       AS ic,
             count(*) FILTER (WHERE NOT (${kapsam}))::int AS dis
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.status = 'active'
         AND ${kural}
    `.execute(this.db);

    return { inScope: rows[0]?.ic ?? 0, outOfScope: rows[0]?.dis ?? 0 };
  }

  /** Önce kişileri özetler, sonra her ortak koşulu özette bir kez değerlendirerek grupları sayar. */
  async ruleCounts(
    tenantId: string,
    gruplar: readonly { id: string; rules: readonly GroupRule[] }[],
    scope: Scope,
  ): Promise<Map<string, MemberCount>> {
    const sonuc = new Map<string, MemberCount>();
    const kapsam = kisiKapsamSql(scope, sql`o.roller`);

    for (let bas = 0; bas < gruplar.length; bas += TOPLU_SAYIM_PARCA) {
      const parca = gruplar.slice(bas, bas + TOPLU_SAYIM_PARCA);
      const benzersizKosullar: GroupRule[] = [];
      const kosulIndeksleri = new Map<string, number>();
      const kayitlar = parca.map(({ rules }, sira) => ({
        sira,
        kosullar: rules.map((kural) => {
          const anahtar = JSON.stringify([kural.field, kural.op, kural.value]);
          const mevcut = kosulIndeksleri.get(anahtar);
          if (mevcut !== undefined) return mevcut;
          const indeks = benzersizKosullar.length;
          benzersizKosullar.push(kural);
          kosulIndeksleri.set(anahtar, indeks);
          return indeks;
        }),
      }));
      const eslesenKosullar = benzersizKosullar.map((kural, i) =>
        sql`CASE WHEN ${this.ruleFragment(tenantId, [kural], OKUNMUS_KISI)} THEN ${sql.lit(i)} END`,
      );

      const { rows } = await sql<{ sira: number; ic: number; dis: number }>`
        WITH kisi AS (
          SELECT p.unit_id, p.source::text AS source,
                 ARRAY(SELECT pr.role_id FROM people.person_roles pr
                        WHERE pr.person_id = p.id ORDER BY pr.role_id) AS rol_idleri
            FROM people.persons p
           WHERE p.tenant_id = ${tenantId}::bigint
             AND p.status = 'active'
        ),
        sayilar AS MATERIALIZED (
          SELECT unit_id, source, rol_idleri, count(*)::int AS n FROM kisi GROUP BY 1, 2, 3
        ),
        ozet AS MATERIALIZED (
          -- Aynı rol kümesindeki kişiler için katalog ve RLS kontrolünü bir kez yap.
          SELECT s.unit_id, s.source, s.n,
                 ARRAY(SELECT r.code FROM people.roles r
                        WHERE r.tenant_id = ${tenantId}::bigint AND r.id = ANY(s.rol_idleri)
                        ORDER BY r.code) AS roller
            FROM sayilar s
        ),
        k AS MATERIALIZED (
          -- Birim yolu ve kapsam kişi başına değil, özet satırı başına çözülür.
          SELECT cu.path, o.source, o.roller, (${kapsam}) AS ic, o.n
            FROM ozet o JOIN org.units cu ON cu.id = o.unit_id
        ),
        eslesmeler AS MATERIALIZED (
          SELECT ic, n, array_remove(ARRAY[${sql.join(eslesenKosullar)}]::int[], NULL) AS kosullar
            FROM k
        )
        SELECT g.sira,
               coalesce(sum(e.n) FILTER (WHERE e.ic), 0)::int AS ic,
               coalesce(sum(e.n) FILTER (WHERE NOT e.ic), 0)::int AS dis
          FROM jsonb_to_recordset(${JSON.stringify(kayitlar)}::jsonb) AS g(sira int, kosullar int[])
          LEFT JOIN eslesmeler e ON cardinality(g.kosullar) > 0 AND g.kosullar <@ e.kosullar
         GROUP BY g.sira ORDER BY g.sira
      `.execute(this.db);

      for (const { sira, ic, dis } of rows) {
        sonuc.set(parca[sira]!.id, { inScope: ic, outOfScope: dis });
      }
    }
    return sonuc;
  }

  /** Statik grubun kapsam içi üyeleri (ada göre sıralı). */
  /**
   * Statik grubun görünen üyeleri. `db` verilirse o bağlantıdan okur: grup satırı
   * kilitlendikten sonra AYNI transaction içinde okumak için (eşzamanlı kaydetme, 3.1).
   */
  async staticMembers(
    tenantId: string,
    groupId: string,
    scope: Scope,
    limit?: number,
    db?: Kysely<DB>,
  ): Promise<MemberRow[]> {
    if (sayisal([groupId]).length === 0) return [];
    const kapsam = this.scopeFragment(scope);

    const { rows } = await sql<MemberRow>`
      SELECT p.id::text AS id, p.first_name, p.last_name, people.primary_role(p.id) AS type, cu.name AS unit_name
        FROM people.group_members gm
        JOIN people.persons p ON p.id = gm.person_id
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE gm.group_id = ${groupId}::bigint
         AND p.tenant_id = ${tenantId}::bigint
         AND p.status = 'active'
         AND ${kapsam}
       ${this.orderAndLimit(limit)}
    `.execute(db ?? this.db);

    return rows;
  }

  /**
   * Grup satırını kilitler (FOR UPDATE). Aynı grubu iki yönetici aynı anda
   * kaydederse ikincisi birincinin bitmesini bekler; böylece birinin eklediği üye
   * diğerinin "silinecek" listesine düşmez (Yapılacaklar 3.1).
   */
  async lockGroup(
    trx: Kysely<DB>,
    tenantId: string,
    groupId: string,
  ): Promise<void> {
    if (sayisal([groupId]).length === 0) return;
    await sql`
      SELECT 1 FROM people.groups
       WHERE tenant_id = ${tenantId}::bigint AND id = ${groupId}::bigint
       FOR UPDATE
    `.execute(trx);
  }

  /** Kurala uyan kapsam içi kişiler (dinamik grubun üyeleri ve kural önizlemesi). */
  async ruleMembers(
    tenantId: string,
    rules: readonly GroupRule[],
    scope: Scope,
    limit?: number,
  ): Promise<MemberRow[]> {
    const kural = this.ruleFragment(tenantId, rules);
    const kapsam = this.scopeFragment(scope);

    const { rows } = await sql<MemberRow>`
      SELECT p.id::text AS id, p.first_name, p.last_name, people.primary_role(p.id) AS type, cu.name AS unit_name
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.status = 'active'
         AND ${kural}
         AND ${kapsam}
       ${this.orderAndLimit(limit)}
    `.execute(this.db);

    return rows;
  }

  /** Yeni grup; dönen değer kaydın kimliği. */
  async insert(
    trx: Kysely<DB>,
    tenantId: string,
    userId: string,
    g: GroupWrite,
  ): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO people.groups (tenant_id, name, description, is_dynamic, rule, created_by)
      VALUES (${tenantId}::bigint, ${g.name}, ${g.description},
              ${g.kind === 'dynamic'}, ${this.ruleJson(g.rules)}::jsonb, ${userId}::bigint)
      RETURNING id::text AS id
    `.execute(trx);

    return rows[0]!.id;
  }

  /**
   * Ad, açıklama ve (dinamikse) kural. Tür sonradan değişmez, bu yüzden yazılmaz.
   * tenant_id koşulu savunma amaçlı: kimlik zaten findById ile kiracıya göre
   * doğrulanıyor, ama yazma sorgusu buna güvenmesin.
   */
  async update(
    trx: Kysely<DB>,
    tenantId: string,
    id: string,
    g: GroupWrite,
  ): Promise<void> {
    await sql`
      UPDATE people.groups
         SET name = ${g.name},
             description = ${g.description},
             rule = ${this.ruleJson(g.rules)}::jsonb
       WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint
    `.execute(trx);
  }

  /** Aktif/pasif. deactivated_at şemadaki CHECK gereği durumla birlikte yazılır. */
  async setStatus(
    trx: Kysely<DB>,
    tenantId: string,
    id: string,
    aktif: boolean,
  ): Promise<void> {
    await trx
      .updateTable('people.groups')
      .set({
        status: aktif ? 'active' : 'passive',
        deactivated_at: aktif ? null : new Date(),
      })
      .where('id', '=', id)
      .where('tenant_id', '=', tenantId)
      .execute();
  }

  /** Üye ekleme; zaten üye olan kişi sessizce atlanır. Dönen değer gerçekten eklenen sayı. */
  async addMembers(
    trx: Kysely<DB>,
    groupId: string,
    personIds: readonly string[],
  ): Promise<number> {
    const sayilar = sayisal(personIds);
    if (sayilar.length === 0) return 0;

    const { rows } = await sql<{ person_id: string }>`
      INSERT INTO people.group_members (group_id, person_id)
      SELECT ${groupId}::bigint, x
        FROM unnest(${sayilar}::bigint[]) AS x
      ON CONFLICT (group_id, person_id) DO NOTHING
      RETURNING person_id::text AS person_id
    `.execute(trx);

    return rows.length;
  }

  /** Üye çıkarma. Dönen değer gerçekten çıkarılan sayı. */
  async removeMembers(
    trx: Kysely<DB>,
    groupId: string,
    personIds: readonly string[],
  ): Promise<number> {
    const sayilar = sayisal(personIds);
    if (sayilar.length === 0) return 0;

    const { rows } = await sql<{ person_id: string }>`
      DELETE FROM people.group_members
       WHERE group_id = ${groupId}::bigint
         AND person_id = ANY(${sayilar}::bigint[])
      RETURNING person_id::text AS person_id
    `.execute(trx);

    return rows.length;
  }

  /**
   * Kural koşulu. Koşullar VE ile bağlanır; boş kural hiç kimseyi getirmez (FALSE) —
   * "kuralsız dinamik grup herkesi kapsar" demek, yanlışlıkla tüm kuruma gönderim
   * yapılmasına açık kapı bırakırdı. Kitle hesabı (dispatch) da kullanır, bu yüzden açık.
   */
  ruleFragment(
    tenantId: string,
    rules: readonly GroupRule[],
    k: KuralKolonlari = KISI_SATIRI,
  ) {
    if (rules.length === 0) return sql`FALSE`;

    const parcalar = rules.map((r) => {
      if (r.field === 'unit') {
        // Birim yolu alt sorgudan okunur: birim taşınsa bile kural doğru çalışır.
        const yol = sql`(
          SELECT su.path FROM org.units su
           WHERE su.id = ${r.value}::bigint AND su.tenant_id = ${tenantId}::bigint
        )`;
        if (r.op === 'under') return sql`${k.path} <@ ${yol}`;
        if (r.op === 'eq') return sql`${k.path} = ${yol}`;
        // neq NULL-guvenli: birim kaydi yoksa alt sorgu NULL doner ve `path <> NULL`
        // de NULL olurdu, yani "o birimde olmayanlar" kurali grubu BOSALTIRDI.
        // IS DISTINCT FROM ile dogru anlam: var olmayan birimde kimse yok, herkes uyar.
        return sql`${k.path} IS DISTINCT FROM ${yol}`;
      }

      // Tür koşulu artık ROLE bakıyor: kişi birden çok rol taşıyabildiği için soru
      // "türü bu mu" değil, "rolleri arasında bu var mı". neq'in karşılığı NOT EXISTS;
      // birim koşulundaki NULL tuzağı burada yok, rolü olmayan kişi doğal olarak uymaz.
      if (r.field === 'type') {
        const varMi = k.rolVar(r.value);
        return r.op === 'neq' ? sql`NOT ${varMi}` : varMi;
      }

      return r.op === 'neq'
        ? sql`${k.source} <> ${r.value}`
        : sql`${k.source} = ${r.value}`;
    });

    return sql`(${sql.join(parcalar, sql` AND `)})`;
  }

  /** rules dizisi jsonb kolonunda {"all": [...]} olarak durur; statikte kolon NULL kalır. */
  private ruleJson(rules: GroupRule[] | null): string | null {
    return rules ? JSON.stringify({ all: rules }) : null;
  }

  /** Üye listelerinin ortak sıralaması (+ istenirse örnek için sınır). */
  private orderAndLimit(limit?: number) {
    const sinir = limit === undefined ? sql`` : sql`LIMIT ${limit}`;
    return sql`
      ORDER BY translate(lower(p.first_name), ${KATLA_FROM}, ${KATLA_TO}),
               translate(lower(p.last_name), ${KATLA_FROM}, ${KATLA_TO}),
               p.id
      ${sinir}
    `;
  }

  /**
   * Kapsam koşulu; üyenin birimi üzerinden kurulur. Atama yoksa hiçbir üye kapsamda
   * sayılmaz (FALSE) — people.repository'deki kuralın aynısı.
   */
  private scopeFragment(scope: Scope) {
    // Kural tek yerde: auth/scope-sql.ts (güvenlik; kopyası tutulmaz). Birim + kişi türü.
    return kisiKapsamSql(scope);
  }
}
