// Birim modülünün SQL'i. Kural (auth.repository ile aynı): repository SQL bilir, HTTP bilmez.
// Transaction'ı servis açar, metotlar dışarıdan verilen bağlantıyı kullanır.
//
// ltree hakkında: org.units.path "u1.u4.u17" biçiminde, id tabanlıdır — birim adı
// değişince yol bozulmaz. Alt ağaç sorguları `<@` ("şu yolun altında mı") ile yapılır ve
// units_path_gist indeksi bunu karşılar. Kysely ltree'yi bilmediği için bu parçalar
// sql`` ile yazılır.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';

/** Ağaç satırı: birim + iki kişi sayısı. */
export interface UnitRow {
  id: string;
  name: string;
  type_id: string;
  parent_id: string | null;
  code: string | null;
  path: string;
  depth: number;
  status: 'active' | 'passive';
  address: string | null;
  city: string | null;
  contact: string | null;
  /** Doğrudan bu birime bağlı aktif kişi. */
  direct_people: number;
  /** Alt birimlerle birlikte aktif kişi. */
  total_people: number;
}

/** Birim türü satırı. */
export interface UnitTypeRow {
  id: string;
  name: string;
  icon: string;
  is_dealer: boolean;
}

/** Geçmiş satırı (arayüzdeki UnitDetail.history). */
export interface HistoryRow {
  at: Date;
  by: string | null;
  note: string | null;
}

/** Ağaç ve detay sorgularının ortak select listesi (iki yerde aynı kalsın diye tek yerde). */
const UNIT_SELECT = sql`
  u.id::text AS id, u.name, u.type_id::text AS type_id, u.parent_id::text AS parent_id,
  u.code, u.path::text AS path, u.depth, u.status, u.address, u.city, u.contact,
  (SELECT count(*) FROM people.persons p
    WHERE p.unit_id = u.id AND p.status = 'active')::int AS direct_people,
  (SELECT count(*) FROM people.persons p
     JOIN org.units cu ON cu.id = p.unit_id
    WHERE cu.tenant_id = u.tenant_id AND cu.path <@ u.path
      AND p.status = 'active')::int AS total_people
`;

@Injectable()
export class UnitsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Transaction açar; servis iş kurallarını bunun içinde yürütür. */
  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /**
   * Okuma metotlarının hangi bağlantıyı kullanacağı: transaction verilmişse o, yoksa
   * havuz. Tekillik kontrolleri transaction içinde çalışmak zorunda — dışarıda yapılırsa
   * kontrol ile yazma arasında başka bir istek araya girebilir.
   */
  private baglanti(db?: Kysely<DB>): Kysely<DB> {
    return db ?? this.db;
  }

  /**
   * Üst birim satırını transaction sonuna kadar kilitler. Aynı üst birim altına
   * eş zamanlı iki ekleme gelirse ikincisi burada bekler, böylece "kardeş adı tekil"
   * kontrolü ile ekleme arasına başka bir istek giremez.
   */
  async lockUnit(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`SELECT 1 FROM org.units WHERE id = ${id}::bigint FOR UPDATE`.execute(
      trx,
    );
  }

  /**
   * Kapsamdaki birimler. Kişi sayıları satır başına alt sorgu ile hesaplanır:
   * birim sayısı yüzlerle ölçülüyor ve ağaç tek istekte çiziliyor.
   */
  async listTree(
    tenantId: string,
    scope: Scope,
    includeInactive: boolean,
  ): Promise<UnitRow[]> {
    const kapsam = this.scopeFragment(scope);
    const durum = includeInactive ? sql`TRUE` : sql`u.status = 'active'`;

    const { rows } = await sql<UnitRow>`
      SELECT ${UNIT_SELECT}
        FROM org.units u
       WHERE u.tenant_id = ${tenantId}::bigint AND ${durum} AND ${kapsam}
       ORDER BY u.path
    `.execute(this.db);

    return rows;
  }

  /** Kurumun tepe birimlerinin (üstü olmayan birimler) yolları. */
  async rootPaths(tenantId: string): Promise<string[]> {
    const { rows } = await sql<{ path: string }>`
      SELECT u.path::text AS path
        FROM org.units u
       WHERE u.tenant_id = ${tenantId}::bigint AND u.parent_id IS NULL
    `.execute(this.db);
    return rows.map((r) => r.path);
  }

  /** Tek birim; kapsam dışındaysa null (çağıran "bulunamadı" der). */
  async findById(
    tenantId: string,
    id: string,
    scope: Scope,
  ): Promise<UnitRow | null> {
    const kapsam = this.scopeFragment(scope);
    const { rows } = await sql<UnitRow>`
      SELECT ${UNIT_SELECT}
        FROM org.units u
       WHERE u.tenant_id = ${tenantId}::bigint AND u.id = ${id}::bigint AND ${kapsam}
    `.execute(this.db);

    return rows[0] ?? null;
  }

  /**
   * Transaction içinde tek birim, kapsam süzgeci olmadan. Aktarımın yazma adımı
   * kullanır: kapsam denetimi planda yapıldı, burada yazılan satırın güncel hâli
   * (path, üst, durum) aynı transaction'dan okunmalı.
   */
  async findByIdInTrx(trx: Kysely<DB>, tenantId: string, id: string): Promise<UnitRow | null> {
    const { rows } = await sql<UnitRow>`
      SELECT ${UNIT_SELECT}
        FROM org.units u
       WHERE u.tenant_id = ${tenantId}::bigint AND u.id = ${id}::bigint
    `.execute(trx);

    return rows[0] ?? null;
  }

  /**
   * Pasife almayı engelleyen sayılar, AYNI transaction'dan. Toplu kapatmada gerekir:
   * az önce kapatılan alt birim bu sayıya girmemeli, yoksa üstü boşaldığı hâlde
   * "alt birimi var" diye atlanırdı.
   */
  async blockers(
    trx: Kysely<DB>,
    tenantId: string,
    id: string,
  ): Promise<{ people: number; children: number }> {
    const { rows } = await sql<{ people: number; children: number }>`
      SELECT (SELECT count(*)::int
                FROM people.persons p
                JOIN org.units alt ON alt.id = p.unit_id
               WHERE alt.tenant_id = ${tenantId}::bigint
                 AND alt.path <@ (SELECT path FROM org.units WHERE id = ${id}::bigint)
                 AND p.status = 'active') AS people,
             (SELECT count(*)::int
                FROM org.units c
               WHERE c.tenant_id = ${tenantId}::bigint
                 AND c.parent_id = ${id}::bigint
                 AND c.status = 'active') AS children
    `.execute(trx);

    return rows[0] ?? { people: 0, children: 0 };
  }

  /** Birimin kaynağı: elle mi açıldı, dosyadan mı geldi, entegrasyondan mı. */
  async setSource(
    trx: Kysely<DB>,
    id: string,
    kaynak: 'manual' | 'excel' | 'integration',
  ): Promise<void> {
    await sql`
      UPDATE org.units SET source = ${kaynak}::org.unit_source WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /** Aynı üst birim altındaki kardeşler (ad çakışması karşılaştırması için). */
  async siblings(
    tenantId: string,
    parentId: string,
    db?: Kysely<DB>,
  ): Promise<{ id: string; name: string }[]> {
    const satirlar = await this.baglanti(db)
      .selectFrom('org.units')
      .select(['id', 'name'])
      .where('tenant_id', '=', tenantId)
      .where('parent_id', '=', parentId)
      .execute();
    return satirlar.map((r) => ({ id: String(r.id), name: r.name }));
  }

  /** Kod kurum genelinde tekil; sahibi başka bir birimse true. */
  async codeTaken(
    tenantId: string,
    code: string,
    exceptId?: string,
    db?: Kysely<DB>,
  ): Promise<boolean> {
    let q = this.baglanti(db)
      .selectFrom('org.units')
      .select('id')
      .where('tenant_id', '=', tenantId)
      .where('code', '=', code);
    if (exceptId) q = q.where('id', '<>', exceptId);
    return (await q.executeTakeFirst()) != null;
  }

  /** Verilen tür bu kiracıya ait mi. */
  async typeExists(
    tenantId: string,
    typeId: string,
    db?: Kysely<DB>,
  ): Promise<boolean> {
    const satir = await this.baglanti(db)
      .selectFrom('org.unit_types')
      .select('id')
      .where('tenant_id', '=', tenantId)
      .where('id', '=', typeId)
      .executeTakeFirst();
    return satir != null;
  }

  async listTypes(tenantId: string): Promise<UnitTypeRow[]> {
    const { rows } = await sql<UnitTypeRow>`
      SELECT id::text AS id, name, icon, is_dealer
        FROM org.unit_types
       WHERE tenant_id = ${tenantId}::bigint
       ORDER BY id
    `.execute(this.db);
    return rows;
  }

  /**
   * Yeni birim. path id'yi içerdiği için iki aşamalı: satır eklenir, dönen id ile
   * path yazılır. Aynı transaction içinde olduğundan arada kimse yarım satırı görmez.
   */
  async insertUnit(
    trx: Kysely<DB>,
    veri: {
      tenantId: string;
      parentId: string;
      parentPath: string;
      typeId: string;
      name: string;
      code: string | null;
      address: string | null;
      city: string | null;
      contact: string | null;
    },
  ): Promise<{ id: string; path: string }> {
    const eklenen = await trx
      .insertInto('org.units')
      .values({
        tenant_id: veri.tenantId,
        parent_id: veri.parentId,
        type_id: veri.typeId,
        name: veri.name,
        code: veri.code,
        // Geçici yol (üstün yolu): hemen aşağıda gerçek id eklenerek düzeltilir.
        path: sql<string>`${veri.parentPath}::ltree`,
        depth: 0,
        address: veri.address,
        city: veri.city,
        contact: veri.contact,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    const id = String(eklenen.id);
    const { rows } = await sql<{ path: string }>`
      UPDATE org.units
         SET path  = ${veri.parentPath}::ltree || ${'u' + id}::ltree,
             depth = nlevel(${veri.parentPath}::ltree)
       WHERE id = ${id}::bigint
       RETURNING path::text AS path
    `.execute(trx);

    return { id, path: rows[0]!.path };
  }

  /** Ad, tür, kod ve kart alanları. Üst birim burada değişmez (taşıma ayrı uç). */
  async updateUnit(
    trx: Kysely<DB>,
    id: string,
    veri: {
      typeId: string;
      name: string;
      code: string | null;
      address: string | null;
      city: string | null;
      contact: string | null;
    },
  ): Promise<void> {
    await trx
      .updateTable('org.units')
      .set({
        type_id: veri.typeId,
        name: veri.name,
        code: veri.code,
        address: veri.address,
        city: veri.city,
        contact: veri.contact,
      })
      .where('id', '=', id)
      .execute();
  }

  /**
   * Taşıma: birimin ve bütün alt ağacının yolu yeni üstün altına kaydırılır.
   * subpath(path, nlevel(eskiYol) - 1) → taşınan birimden itibaren göreli yol
   * (eskiYol 'a.b.c' ise taşınan birim için 'c', altındaki için 'c.d'); başına yeni
   * üstün yolu eklenir. Kişiler birimle gider; yayınlanmış raporlar kendi yolunu
   * sakladığı için etkilenmez.
   */
  /**
   * Alt ağacın yüksekliği: birimin kendisi 1, en derin torunu kaç kademe aşağıdaysa o kadar.
   * Taşımada gerekir — taşınan ağacın tamamı derinlik sınırının içinde kalmalı.
   */
  async subtreeHeight(tenantId: string, path: string): Promise<number> {
    const { rows } = await sql<{ h: number }>`
      SELECT max(nlevel(u.path)) - nlevel(${path}::ltree) + 1 AS h
        FROM org.units u
       WHERE u.tenant_id = ${tenantId}::bigint AND u.path <@ ${path}::ltree
    `.execute(this.db);

    return Number(rows[0]?.h ?? 1);
  }

  async moveSubtree(
    trx: Kysely<DB>,
    veri: {
      tenantId: string;
      id: string;
      oldPath: string;
      newParentId: string;
      newParentPath: string;
    },
  ): Promise<void> {
    await sql`
      UPDATE org.units
         SET path  = ${veri.newParentPath}::ltree || subpath(path, nlevel(${veri.oldPath}::ltree) - 1),
             depth = nlevel(${veri.newParentPath}::ltree)
                     + nlevel(subpath(path, nlevel(${veri.oldPath}::ltree) - 1)) - 1
       WHERE tenant_id = ${veri.tenantId}::bigint AND path <@ ${veri.oldPath}::ltree
    `.execute(trx);

    // Rol atamaları birim yolunun KOPYASINI tutar (iam.role_assignments.unit_path).
    // Kopya eski yolda kalırsa o birime atanmış yönetici kapsamını sessizce kaybeder;
    // bu yüzden taşınan alt ağaçtaki her birimin atamaları yeni yolla eşitlenir.
    // (Yukarıdaki UPDATE'ten sonra çalışır: u.path artık yeni yoldur.)
    await sql`
      UPDATE iam.role_assignments ra
         SET unit_path = u.path
        FROM org.units u
       WHERE ra.unit_id = u.id
         AND u.tenant_id = ${veri.tenantId}::bigint
         AND u.path <@ (${veri.newParentPath}::ltree
                        || subpath(${veri.oldPath}::ltree, nlevel(${veri.oldPath}::ltree) - 1))
         AND ra.unit_path IS DISTINCT FROM u.path
    `.execute(trx);

    // Üst bağı yalnız taşınan birim için değişir; alt birimlerin üstü aynı kaldı.
    await trx
      .updateTable('org.units')
      .set({ parent_id: veri.newParentId })
      .where('id', '=', veri.id)
      .execute();
  }

  /** Pasife alma / aktifleştirme. deactivated_at ile status birlikte gider (şema CHECK'i). */
  async setStatus(trx: Kysely<DB>, id: string, aktif: boolean): Promise<void> {
    await trx
      .updateTable('org.units')
      .set({
        status: aktif ? 'active' : 'passive',
        deactivated_at: aktif ? null : new Date(),
      })
      .where('id', '=', id)
      .execute();
  }

  /** Alt ağaçtaki (kendisi dahil) aktif kişi sayısı. */
  async countPeopleInSubtree(tenantId: string, path: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n
        FROM people.persons p
        JOIN org.units u ON u.id = p.unit_id
       WHERE u.tenant_id = ${tenantId}::bigint
         AND u.path <@ ${path}::ltree
         AND p.status = 'active'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /**
   * Birim aktif mi. Kapsam süzgeci YOK: kapsamın tepesindeki birimin üstü kapsam dışı
   * kalır, ama yeniden aktifleştirmede o üstün durumu yine de bilinmek zorunda.
   */
  async isActive(tenantId: string, id: string): Promise<boolean> {
    const { rows } = await sql<{ aktif: boolean }>`
      SELECT (status = 'active') AS aktif
        FROM org.units
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(this.db);
    return rows[0]?.aktif ?? false;
  }

  /** Doğrudan altındaki aktif birim sayısı. */
  async countActiveChildren(tenantId: string, id: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n
        FROM org.units
       WHERE tenant_id = ${tenantId}::bigint AND parent_id = ${id}::bigint AND status = 'active'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /**
   * Geçmişe bir dilim ekler: önce açık dilim kapatılır, sonra o anki durum yazılır.
   * Böylece tablo hem "şu tarihte şu addaydı" (SCD2) hem olay günlüğü olarak okunur.
   */
  async appendHistory(
    trx: Kysely<DB>,
    veri: {
      unitId: string;
      name: string;
      parentId: string | null;
      path: string;
      note: string;
      changedBy: string;
    },
  ): Promise<void> {
    const simdi = new Date();

    await trx
      .updateTable('org.unit_history')
      .set({ valid_to: simdi })
      .where('unit_id', '=', veri.unitId)
      .where('valid_to', 'is', null)
      .execute();

    await trx
      .insertInto('org.unit_history')
      .values({
        unit_id: veri.unitId,
        name: veri.name,
        parent_id: veri.parentId,
        path: sql<string>`${veri.path}::ltree`,
        valid_from: simdi,
        note: veri.note,
        changed_by: veri.changedBy,
      })
      .execute();
  }

  /**
   * Birim kartındaki geçmiş listesi (yeniden eskiye).
   * note'u olmayan satırlar atlanır: onlar 020 öncesinden kalan dilimler.
   */
  async historyOf(unitId: string): Promise<HistoryRow[]> {
    const { rows } = await sql<HistoryRow>`
      SELECT h.valid_from AS at, coalesce(u.name, 'Sistem') AS by, h.note
        FROM org.unit_history h
        LEFT JOIN iam.users u ON u.id = h.changed_by
       WHERE h.unit_id = ${unitId}::bigint AND h.note IS NOT NULL
       ORDER BY h.valid_from DESC, h.id DESC
    `.execute(this.db);
    return rows;
  }

  async insertType(
    trx: Kysely<DB>,
    veri: {
      tenantId: string;
      code: string;
      name: string;
      icon: string;
      isDealer: boolean;
    },
  ): Promise<UnitTypeRow> {
    const eklenen = await trx
      .insertInto('org.unit_types')
      .values({
        tenant_id: veri.tenantId,
        code: veri.code,
        name: veri.name,
        icon: veri.icon,
        is_dealer: veri.isDealer,
      })
      .returning(['id', 'name', 'icon', 'is_dealer'])
      .executeTakeFirstOrThrow();

    return {
      id: String(eklenen.id),
      name: eklenen.name,
      icon: eklenen.icon,
      is_dealer: eklenen.is_dealer,
    };
  }

  async updateType(
    trx: Kysely<DB>,
    tenantId: string,
    id: string,
    veri: { name: string; icon: string; isDealer: boolean },
  ): Promise<UnitTypeRow | null> {
    // tenant_id koşulu burada da var: servis zaten doğruluyor, ama repository tek
    // başına çağrıldığında başka kiracının türüne dokunmamalı.
    const satir = await trx
      .updateTable('org.unit_types')
      .set({ name: veri.name, icon: veri.icon, is_dealer: veri.isDealer })
      .where('tenant_id', '=', tenantId)
      .where('id', '=', id)
      .returning(['id', 'name', 'icon', 'is_dealer'])
      .executeTakeFirst();

    return satir
      ? {
          id: String(satir.id),
          name: satir.name,
          icon: satir.icon,
          is_dealer: satir.is_dealer,
        }
      : null;
  }

  /** Türü kullanan birim sayısı (pasifler dahil); tür bu kiracıda yoksa null. Satır kilitlenir. */
  async countUnitsOfType(trx: Kysely<DB>, tenantId: string, id: string): Promise<number | null> {
    const { rows } = await sql<{ n: string }>`
      SELECT (SELECT count(*) FROM org.units u WHERE u.type_id = t.id)::text AS n
        FROM org.unit_types t
       WHERE t.tenant_id = ${tenantId}::bigint AND t.id = ${id}::bigint
         FOR UPDATE
    `.execute(trx);
    return rows[0] ? Number(rows[0].n) : null;
  }

  async deleteType(trx: Kysely<DB>, tenantId: string, id: string): Promise<void> {
    await trx
      .deleteFrom('org.unit_types')
      .where('tenant_id', '=', tenantId)
      .where('id', '=', id)
      .execute();
  }

  /** Bu kiracıda kullanılan tür kodları (yeni tür için çakışmasız kod üretmek üzere). */
  async typeCodes(tenantId: string): Promise<string[]> {
    const satirlar = await this.db
      .selectFrom('org.unit_types')
      .select('code')
      .where('tenant_id', '=', tenantId)
      .execute();
    return satirlar.map((r) => r.code);
  }

  /**
   * Kapsam koşulu. Atama yoksa hiçbir birim görünmez (FALSE) — "kapsam boşsa kullanıcı
   * hiçbir şey görmez" kuralı scope.ts'te de böyle.
   */
  private scopeFragment(scope: Scope) {
    // Kural tek yerde: auth/scope-sql.ts (güvenlik; kopyası tutulmaz).
    return kapsamSql(scope, 'u.path');
  }
}
