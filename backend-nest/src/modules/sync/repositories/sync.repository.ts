// Senkron çekirdeğinin SQL'i. Kural (people.repository ile aynı): repository SQL bilir,
// HTTP bilmez.
//
// Buradaki okumaların tamamı TOPLU: 500 satırlık dosya için 500 sorgu değil, dört sorgu
// atılır (birimler, sicile göre kayıtlar, numaraya göre kayıtlar, aynı adlılar). Plan
// bunları hazır alır ve veritabanına hiç dönmez.
//
// Yazmada kişi tablosuna dokunan SQL burada TEKRARLANMAZ: insert/update/history/grup
// işlemleri people.repository'deki metotlarla yapılır (apply.ts). Burada yalnız senkronun
// kendi tabloları (import_batches, import_rows, import_layouts) ve toplu okumalar var.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { fold, normRef } from '../../../common/text/text.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kapsamSql, kisiKapsamSql } from '../../auth/lib/scope-sql.js';
import type { PersonType } from '../../people/people.types.js';
import type { CandidateRef, ExistingRow, SourceRow, SyncLookup } from '../sync.types.js';
import type { ExistingUnit, MissingUnit, UnitLookup } from '../unit-sync.types.js';

/** fold() ile aynı sadeleştirmeyi SQL tarafında yapan translate() çiftleri. */
const KATLA_FROM = 'çğıöşüİ̇';
const KATLA_TO = 'cgiosui';

/** Eşleşme sorgularının ortak select listesi. */
const EXISTING_SELECT = sql`
  p.id::text AS id, people.primary_role(p.id) AS type, p.first_name, p.last_name, p.external_ref,
  p.unit_id::text AS unit_id, cu.name AS unit_name, cu.code AS unit_code,
  cu.path::text AS unit_path,
  p.phone_bidx, p.phone_last4, p.source, p.status,
  p.sms_ok, p.wa_ok, p.email_ok, p.email_enc,
  (SELECT coalesce(array_agg(r.code ORDER BY r.sort, r.code), '{}')
     FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id
    WHERE pr.person_id = p.id) AS roles
`;

/** Geçmiş listesi satırı (sözleşmedeki ImportHistoryRow). */
export interface BatchRow {
  id: string;
  at: Date;
  state: string;
  column_map: unknown;
  file_name: string | null;
  by: string | null;
  entity: string;
  added_ct: number;
  updated_ct: number;
  skipped_ct: number;
  deactivated_ct: number;
  error_ct: number;
}

/** Kaydedilmiş dosya düzeni satırı. */
export interface LayoutRow {
  id: string;
  name: string;
  headers: unknown;
  column_map: unknown;
  value_map: unknown;
  by: string | null;
  at: Date;
}

@Injectable()
export class SyncRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  // --- Plan için toplu okumalar ---

  /**
   * Birim planının ihtiyaç duyduğu her şey: kurumun bütün ağacı ve tür listesi.
   * Kurum ağacı birkaç yüz satırdır, tamamını okumak tek sorgu ve en basit yol.
   * Kapsam kümesi boş bırakılırsa (yetki sınırsızsa) plan kapsam denetimi yapmaz.
   */
  async loadUnitLookup(tenantId: string, scope: Scope): Promise<UnitLookup> {
    const { rows } = await sql<ExistingUnit>`
      SELECT u.id::text AS id, u.name, u.code, u.parent_id::text AS parent_id,
             u.path::text AS path, u.depth, u.type_id::text AS type_id, u.status::text AS status,
             u.address, u.city, u.contact,
             (SELECT count(*)::int FROM people.persons p
               WHERE p.unit_id = u.id AND p.status = 'active') AS active_people,
             (SELECT count(*)::int FROM org.units c
               WHERE c.parent_id = u.id AND c.status = 'active') AS active_children
        FROM org.units u
       WHERE u.tenant_id = ${tenantId}::bigint
       ORDER BY u.path
    `.execute(this.db);

    const { rows: turler } = await sql<{ id: string; name: string }>`
      SELECT id::text AS id, name FROM org.unit_types WHERE tenant_id = ${tenantId}::bigint
    `.execute(this.db);

    const all = new Map<string, ExistingUnit>();
    const byCode = new Map<string, ExistingUnit>();
    const byParentAndName = new Map<string, ExistingUnit>();
    const byName = new Map<string, ExistingUnit[]>();
    let root: ExistingUnit | null = null;

    for (const u of rows) {
      all.set(u.id, u);
      if (u.code) byCode.set(normRef(u.code), u);
      byParentAndName.set(`${u.parent_id ?? 'KOK'}|${fold(u.name)}`, u);
      byName.set(fold(u.name), [...(byName.get(fold(u.name)) ?? []), u]);
      if (u.depth === 0 && !root) root = u;
    }

    // Kapsam kümesi: sınırsız yetkide boş bırakılır, plan o zaman denetim yapmaz.
    const scopeIds = new Set<string>();
    if (!scope.allUnits) {
      for (const u of rows) {
        const altta = scope.subtreePaths.some((p) => u.path === p || u.path.startsWith(`${p}.`));
        const tam = scope.exactPaths.includes(u.path);
        if (altta || tam) scopeIds.add(u.id);
      }
    }

    return {
      all,
      byCode,
      byParentAndName,
      byName,
      root,
      types: new Map(turler.map((t) => [fold(t.name), t.id])),
      scope: scopeIds,
    };
  }

  /**
   * Dosyada geçmeyen aktif birimler: pasife alma adayları. `eslesenler` plandaki
   * eşleşen birim kimlikleridir; kök ve kapsam dışı birimler hiç gelmez.
   */
  async missingUnits(
    tenantId: string,
    scope: Scope,
    eslesenler: readonly string[],
  ): Promise<MissingUnit[]> {
    const lookup = await this.loadUnitLookup(tenantId, scope);
    const esles = new Set(eslesenler);

    // Ekranda ltree yolu ("merkez.u142") bir şey anlatmaz: ad zinciri kurulur.
    const adYolu = (u: ExistingUnit): string => {
      const adlar: string[] = [];
      let x: ExistingUnit | undefined = u;
      while (x) {
        adlar.unshift(x.name);
        x = x.parent_id ? lookup.all.get(x.parent_id) : undefined;
      }
      return adlar.join(' > ');
    };

    return [...lookup.all.values()]
      .filter((u) => u.status === 'active' && u.depth > 0 && !esles.has(u.id))
      .filter((u) => scope.allUnits || lookup.scope.has(u.id))
      .map((u) => ({
        id: u.id,
        name: u.name,
        path: adYolu(u),
        depth: u.depth,
        blocked: u.active_people > 0 || u.active_children > 0,
        activePeople: u.active_people,
        activeChildren: u.active_children,
      }));
  }

  /**
   * Planın ihtiyaç duyduğu her şeyi dört sorguyla okur.
   * `refs` ve `bidxs` çağıran tarafından normalleştirilmiş olarak verilir.
   */
  async loadLookup(
    tenantId: string,
    scope: Scope,
    rows: readonly SourceRow[],
    refs: readonly string[],
    bidxs: readonly Buffer[],
    adlar: readonly { unitId: string; folded: string }[],
  ): Promise<SyncLookup> {
    const [units, byRef, byPhone, sameName] = await Promise.all([
      this.units(tenantId, scope),
      this.byRef(tenantId, refs),
      this.byPhone(tenantId, bidxs),
      this.sameName(tenantId, scope, adlar),
    ]);

    // Dosyada hiç geçmeyen birimi taşımanın anlamı yok; harita yine tamamını tutuyor
    // çünkü eşleşen kaydın birimi dosyada geçmeyebilir (birim değişikliği uyarısı).
    void rows;

    return { units: units.map, scope: units.scope, types: scope.types, byRef, byPhone, sameName };
  }

  /** Kiracının bütün birimleri + hangileri yöneticinin kapsamında. */
  async units(
    tenantId: string,
    scope: Scope,
  ): Promise<{ map: SyncLookup['units']; scope: Set<string> }> {
    const { rows } = await sql<{ id: string; name: string; active: boolean; in_scope: boolean }>`
      SELECT cu.id::text AS id, cu.name, (cu.status = 'active') AS active,
             ${this.birimKapsami(scope)} AS in_scope
        FROM org.units cu
       WHERE cu.tenant_id = ${tenantId}::bigint
    `.execute(this.db);

    const map: SyncLookup['units'] = new Map();
    const kapsamda = new Set<string>();
    for (const r of rows) {
      map.set(r.id, { name: r.name, active: r.active });
      if (r.in_scope) kapsamda.add(r.id);
    }
    return { map, scope: kapsamda };
  }

  /** Sicil / cari koda göre eşleşen kayıtlar (pasifler dahil: tekillik onları da kapsıyor). */
  /**
   * Kimliğe göre kayıtlar. "Olası tekrar" satırında kullanıcı "bu aynı kişi" dediğinde
   * hedef kayıt gerekiyor; o kayıt tanımı gereği ne sicille ne telefonla eşleşmiştir,
   * yani öteki haritalarda YOKTUR (aynı adlı aday olarak bulunmuştur).
   */
  async byIds(tenantId: string, ids: readonly string[]): Promise<ExistingRow[]> {
    const sayisal = ids.filter((x) => /^\d+$/.test(x));
    if (sayisal.length === 0) return [];
    const { rows } = await sql<ExistingRow>`
      SELECT ${EXISTING_SELECT}
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.id = ANY(${sayisal}::bigint[])
    `.execute(this.db);
    return rows;
  }

  async byRef(tenantId: string, refs: readonly string[]): Promise<Map<string, ExistingRow>> {
    if (refs.length === 0) return new Map();
    const { rows } = await sql<ExistingRow>`
      SELECT ${EXISTING_SELECT}
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.external_ref = ANY(${[...refs]}::text[])
    `.execute(this.db);

    return new Map(rows.map((r) => [r.external_ref!, r]));
  }

  /**
   * Telefon kör indeksine göre kayıtlar. Aynı numara pasif kayıtlarda birden fazla
   * olabilir (tekillik yalnız aktifleri kapsıyor), bu yüzden değer bir DİZİ.
   * Sıra: aktif olan başta — plan ilk elemanı "eşleşen kayıt" sayıyor.
   */
  async byPhone(
    tenantId: string,
    bidxs: readonly Buffer[],
  ): Promise<Map<string, ExistingRow[]>> {
    if (bidxs.length === 0) return new Map();
    const { rows } = await sql<ExistingRow>`
      SELECT ${EXISTING_SELECT}
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.phone_bidx = ANY(${[...bidxs]}::bytea[])
       ORDER BY (p.status = 'active') DESC, p.id
    `.execute(this.db);

    const map = new Map<string, ExistingRow[]>();
    for (const r of rows) {
      const key = r.phone_bidx!.toString('hex');
      map.set(key, [...(map.get(key) ?? []), r]);
    }
    return map;
  }

  /**
   * Olası tekrar: aynı birimde aynı adlı AKTİF kişiler. Yalnız kapsam içindekiler —
   * "aynı adlı biri var" uyarısı görmeye yetkin olmadığın kişi için verilmez.
   */
  private async sameName(
    tenantId: string,
    scope: Scope,
    adlar: readonly { unitId: string; folded: string }[],
  ): Promise<Map<string, CandidateRef[]>> {
    if (adlar.length === 0) return new Map();
    const birimler = [...new Set(adlar.map((a) => a.unitId))].filter(Boolean);
    const katlanmis = [...new Set(adlar.map((a) => a.folded))].filter(Boolean);
    if (birimler.length === 0 || katlanmis.length === 0) return new Map();

    const { rows } = await sql<{
      id: string;
      unit_id: string;
      name: string;
      unit_name: string;
      phone_last4: string | null;
      folded: string;
    }>`
      SELECT p.id::text AS id, p.unit_id::text AS unit_id,
             p.first_name || ' ' || p.last_name AS name,
             cu.name AS unit_name, p.phone_last4,
             translate(lower(p.first_name || ' ' || p.last_name),
                       ${KATLA_FROM}, ${KATLA_TO}) AS folded
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.status = 'active'
         AND p.unit_id = ANY(${birimler}::bigint[])
         AND translate(lower(p.first_name || ' ' || p.last_name),
                       ${KATLA_FROM}, ${KATLA_TO}) = ANY(${katlanmis}::text[])
         AND ${this.kapsam(scope)}
    `.execute(this.db);

    const map = new Map<string, CandidateRef[]>();
    for (const r of rows) {
      const key = `${r.unit_id}|${r.folded}`;
      const aday: CandidateRef = {
        id: r.id,
        name: r.name,
        unit: r.unit_name,
        phoneLast4: r.phone_last4,
      };
      map.set(key, [...(map.get(key) ?? []), aday]);
    }
    return map;
  }

  /**
   * Ada göre eşleşen kayıtlar (Excel ile pasife alma, 'name' anahtarı). Yalnız KAPSAM İÇİ
   * kayıtlar; kapsam dışındaki kayıt "bulunamadı" sayılır.
   *
   * Anahtar sadeleştirilmiş ad soyad (fold): "AYŞE YILMAZ" ile "Ayse Yilmaz" aynı.
   * Aynı ada birden fazla kişi uyabilir, bu yüzden değer bir DİZİ — kararı servis verir.
   */
  async byName(
    tenantId: string,
    scope: Scope,
    katlanmisAdlar: readonly string[],
  ): Promise<Map<string, ExistingRow[]>> {
    if (katlanmisAdlar.length === 0) return new Map();
    const { rows } = await sql<ExistingRow & { folded: string }>`
      SELECT ${EXISTING_SELECT},
             translate(lower(p.first_name || ' ' || p.last_name),
                       ${KATLA_FROM}, ${KATLA_TO}) AS folded
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND translate(lower(p.first_name || ' ' || p.last_name),
                       ${KATLA_FROM}, ${KATLA_TO}) = ANY(${[...katlanmisAdlar]}::text[])
         AND ${this.kapsam(scope)}
       ORDER BY (p.status = 'active') DESC, p.id
    `.execute(this.db);

    const map = new Map<string, ExistingRow[]>();
    for (const r of rows) {
      map.set(r.folded, [...(map.get(r.folded) ?? []), r]);
    }
    return map;
  }

  /**
   * "Gelen listede olmayan" kişiler: seçilen birim VE altında, türü uyan, kapsam içi,
   * AKTİF, kaynağı kilitli OLMAYAN ve dosyada eşleşmemiş kayıtlar.
   * Entegrasyon kaydı dışarıda bırakılır: kaynağında kapatılması gerekir.
   */
  async missing(
    tenantId: string,
    scope: Scope,
    unitId: string,
    type: PersonType | '',
    eslesenIds: readonly string[],
    /** true: yalnız şirket sisteminden gelmiş kişiler (çekme senkronu); false: onlar HARİÇ (Excel). */
    yalnizEntegrasyon = false,
  ): Promise<{ id: string; name: string; unit_id: string }[]> {
    const tur = type
      ? sql`AND EXISTS (SELECT 1 FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id WHERE pr.person_id = p.id AND r.code = ${type})`
      : sql``;
    const haric =
      eslesenIds.length > 0 ? sql`AND NOT (p.id = ANY(${[...eslesenIds]}::bigint[]))` : sql``;

    const { rows } = await sql<{ id: string; name: string; unit_id: string }>`
      SELECT p.id::text AS id, p.first_name || ' ' || p.last_name AS name,
             p.unit_id::text AS unit_id
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.status = 'active'
         AND ${yalnizEntegrasyon ? sql`p.source = 'integration'` : sql`p.source <> 'integration'`}
         AND cu.path <@ (
           SELECT su.path FROM org.units su
            WHERE su.id = ${unitId}::bigint AND su.tenant_id = ${tenantId}::bigint
         )
         AND ${this.kapsam(scope)}
         ${tur} ${haric}
       ORDER BY p.id
    `.execute(this.db);

    return rows;
  }

  /** Kişiyi şirket sistemine bağlar: artık kimlik alanları panelden değiştirilemez. */
  async markIntegration(trx: Kysely<DB>, personId: string): Promise<void> {
    await sql`UPDATE people.persons SET source = 'integration' WHERE id = ${personId}::bigint AND source <> 'integration'`.execute(trx);
  }

  /** Dosyadaki grup adının karşılığı: statik ve aktif grup. Yoksa null. */
  async staticGroupByName(tenantId: string, name: string): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      SELECT g.id::text AS id
        FROM people.groups g
       WHERE g.tenant_id = ${tenantId}::bigint
         AND g.is_dynamic = false
         AND g.status = 'active'
         AND translate(lower(g.name), ${KATLA_FROM}, ${KATLA_TO}) = ${fold(name)}
       LIMIT 1
    `.execute(this.db);

    return rows[0]?.id ?? null;
  }

  // --- Aktarım partisi ---

  /** Önizlemeyi kaydeder: state = 'ready' (onay bekliyor). Dönüş: parti kimliği. */
  async insertBatch(
    trx: Kysely<DB>,
    veri: {
      tenantId: string;
      createdBy: string | null;
      source: 'excel' | 'pull' | 'push' | 'sftp';
      entity: 'people' | 'units';
      fileName: string | null;
      contentHash: Buffer | null;
      columnMap: unknown;
      errorCt: number;
    },
  ): Promise<string> {
    const eklenen = await trx
      .insertInto('people.import_batches')
      .values({
        tenant_id: veri.tenantId,
        created_by: veri.createdBy,
        source: veri.source,
        entity: veri.entity,
        file_name: veri.fileName,
        content_hash: veri.contentHash,
        column_map: JSON.stringify(veri.columnMap) as never,
        error_ct: veri.errorCt,
        state: 'ready',
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    return String(eklenen.id);
  }

  /** Satırların ham hâli ve ön kontrol sonucu. Tek sorguda yazılır. */
  async insertRows(
    trx: Kysely<DB>,
    batchId: string,
    satirlar: readonly { rowNo: number; raw: unknown; outcome: string | null; errors: unknown }[],
  ): Promise<void> {
    if (satirlar.length === 0) return;
    await trx
      .insertInto('people.import_rows')
      .values(
        satirlar.map((s) => ({
          batch_id: batchId,
          row_no: s.rowNo,
          raw: JSON.stringify(s.raw) as never,
          outcome: s.outcome,
          errors: s.errors === null ? null : (JSON.stringify(s.errors) as never),
        })),
      )
      .execute();
  }

  /** Uygulama bitince satırın sonucu ve bağlandığı kişi yazılır. */
  async setRowOutcome(
    trx: Kysely<DB>,
    batchId: string,
    rowNo: number,
    outcome: string,
    personId: string | null,
    /** Atlama sebebi ya da hata listesi; rapor ucu bunu metne çeviriyor. */
    errors: unknown = null,
  ): Promise<void> {
    await trx
      .updateTable('people.import_rows')
      .set({
        outcome,
        person_id: personId,
        errors: errors === null ? null : (JSON.stringify(errors) as never),
      })
      .where('batch_id', '=', batchId)
      .where('row_no', '=', rowNo)
      .execute();
  }

  /** Pasife alınan kişiler için satır: dosyada yoktu, numarası yok. */
  async insertDeactivateRows(
    trx: Kysely<DB>,
    batchId: string,
    kisiler: readonly { id: string; name: string }[],
    ilkRowNo: number,
  ): Promise<void> {
    if (kisiler.length === 0) return;
    await trx
      .insertInto('people.import_rows')
      .values(
        kisiler.map((k, i) => ({
          batch_id: batchId,
          row_no: ilkRowNo + i,
          raw: JSON.stringify({ name: k.name, note: 'gelen listede yok' }) as never,
          outcome: 'deactivate',
          person_id: k.id,
        })),
      )
      .execute();
  }

  /** Sayaçlar ve son durum. */
  async finishBatch(
    trx: Kysely<DB>,
    batchId: string,
    sayac: {
      added: number;
      updated: number;
      skipped: number;
      deactivated: number;
      errors: number;
      state: 'applied' | 'failed';
    },
  ): Promise<void> {
    await trx
      .updateTable('people.import_batches')
      .set({
        added_ct: sayac.added,
        updated_ct: sayac.updated,
        skipped_ct: sayac.skipped,
        deactivated_ct: sayac.deactivated,
        error_ct: sayac.errors,
        state: sayac.state,
      })
      .where('id', '=', batchId)
      .execute();
  }

  /** Parti, kimliğiyle. Kapsam denetimi yok: parti kurumun, kişiye bağlı değil. */
  async batchById(tenantId: string, id: string): Promise<BatchRow | null> {
    const { rows } = await sql<BatchRow>`
      SELECT b.id::text AS id, b.created_at AS at, b.state, b.column_map, b.file_name,
             coalesce(u.name, 'Sistem') AS by, b.entity,
             b.added_ct, b.updated_ct, b.skipped_ct, b.deactivated_ct, b.error_ct
        FROM people.import_batches b
        LEFT JOIN iam.users u ON u.id = b.created_by
       WHERE b.tenant_id = ${tenantId}::bigint AND b.id = ${id}::bigint
    `.execute(this.db);

    return rows[0] ?? null;
  }

  /**
   * Geçmiş listesi: uygulanmış partiler, yenisi üstte. Onaylanmamış önizleme görünmez.
   * `entity` zorunlu: kişi ve birim aktarımları ayrı ekranlarda, birbirine karışmamalı.
   */
  async batches(tenantId: string, entity: 'people' | 'units'): Promise<BatchRow[]> {
    const { rows } = await sql<BatchRow>`
      SELECT b.id::text AS id, b.created_at AS at, b.state, b.column_map, b.file_name,
             coalesce(u.name, 'Sistem') AS by, b.entity,
             b.added_ct, b.updated_ct, b.skipped_ct, b.deactivated_ct, b.error_ct
        FROM people.import_batches b
        LEFT JOIN iam.users u ON u.id = b.created_by
       WHERE b.tenant_id = ${tenantId}::bigint AND b.state = 'applied'
         AND b.entity = ${entity}
       ORDER BY b.created_at DESC
       LIMIT 50
    `.execute(this.db);

    return rows;
  }

  /**
   * Partinin ham satırları. Önizleme ile uygulama arasında plan yeniden kurulduğu için
   * dosyanın kendisi değil, bu satırlar kaynaktır.
   */
  async rawRowsOfBatch(tenantId: string, batchId: string): Promise<{ row_no: number; raw: unknown }[]> {
    const { rows } = await sql<{ row_no: number; raw: unknown }>`
      SELECT r.row_no, r.raw
        FROM people.import_rows r
        JOIN people.import_batches b ON b.id = r.batch_id
       WHERE b.tenant_id = ${tenantId}::bigint AND r.batch_id = ${batchId}::bigint
       ORDER BY r.row_no
    `.execute(this.db);

    return rows;
  }

  /** Satır raporu: "Eklendi", "Güncellendi", "Atlandı: …". */
  async rowsOfBatch(
    tenantId: string,
    batchId: string,
  ): Promise<{ row_no: number; outcome: string | null; errors: unknown }[]> {
    const { rows } = await sql<{ row_no: number; outcome: string | null; errors: unknown }>`
      SELECT r.row_no, r.outcome, r.errors
        FROM people.import_rows r
        JOIN people.import_batches b ON b.id = r.batch_id
       WHERE b.tenant_id = ${tenantId}::bigint AND r.batch_id = ${batchId}::bigint
       ORDER BY r.row_no
    `.execute(this.db);

    return rows;
  }

  /** Aynı içerik daha önce yüklendi mi: ilk yüklemenin zamanı. */
  async previousUpload(tenantId: string, hash: Buffer): Promise<Date | null> {
    const { rows } = await sql<{ at: Date }>`
      SELECT min(b.created_at) AS at
        FROM people.import_batches b
       WHERE b.tenant_id = ${tenantId}::bigint AND b.content_hash = ${hash}
    `.execute(this.db);

    return rows[0]?.at ?? null;
  }

  // --- Dosya düzenleri ---

  async layouts(tenantId: string): Promise<LayoutRow[]> {
    const { rows } = await sql<LayoutRow>`
      SELECT l.id::text AS id, l.name, l.headers, l.column_map, l.value_map,
             coalesce(u.name, 'Sistem') AS by, l.created_at AS at
        FROM people.import_layouts l
        LEFT JOIN iam.users u ON u.id = l.created_by
       WHERE l.tenant_id = ${tenantId}::bigint
       ORDER BY l.name
    `.execute(this.db);

    return rows;
  }

  /** Aynı adlı düzen varsa üstüne yazar (sözleşmedeki saveLayout davranışı). */
  async saveLayout(
    tenantId: string,
    createdBy: string,
    veri: { name: string; headers: unknown; columnMap: unknown; valueMap: unknown },
  ): Promise<string> {
    const eklenen = await this.db
      .insertInto('people.import_layouts')
      .values({
        tenant_id: tenantId,
        created_by: createdBy,
        name: veri.name,
        headers: JSON.stringify(veri.headers) as never,
        column_map: JSON.stringify(veri.columnMap) as never,
        value_map: JSON.stringify(veri.valueMap) as never,
      })
      .onConflict((oc) =>
        oc.columns(['tenant_id', 'name']).doUpdateSet({
          headers: JSON.stringify(veri.headers) as never,
          column_map: JSON.stringify(veri.columnMap) as never,
          value_map: JSON.stringify(veri.valueMap) as never,
          created_by: createdBy,
          created_at: new Date(),
        }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();

    return String(eklenen.id);
  }

  /** people.repository'deki ile aynı kural; birim tablosu her sorguda cu diye bağlanır. */
  private kapsam(scope: Scope) {
    // Kural tek yerde: auth/scope-sql.ts (güvenlik; kopyası tutulmaz). Birim + kişi türü.
    return kisiKapsamSql(scope);
  }

  /** Yalnız birim tablosu (kişi yok): birim boyutu. */
  private birimKapsami(scope: Scope) {
    return kapsamSql(scope, 'cu.path');
  }
}
