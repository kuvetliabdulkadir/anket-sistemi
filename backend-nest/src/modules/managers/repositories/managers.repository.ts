// Yönetici uçlarının SQL'i.
//
// "Yönetici" ayrı bir tablo değil: iam.users'ın panele giren kullanıcılarıdır. Paket
// (iam.roles) ve kapsam (iam.role_assignments) üzerinden yetkilenir; kişiye özel izinler
// iam.special_grants'ta durur (mode = add/remove).
//
// Durum üç değerli ve iki kolondan türer:
//   password IS NULL  -> 'pending'  (davet gönderildi, bağlantı henüz kullanılmadı)
//   status = 'passive'-> 'inactive'
//   diğer             -> 'active'
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { fold, likeKacir, KATLA_FROM, KATLA_TO } from '../../../common/text/text.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

/** Liste ve detayın ortak satırı. */
export interface ManagerRow {
  id: string;
  name: string;
  email: string | null;
  parent_id: string | null;
  parent_name: string | null;
  is_admin: boolean;
  status: string;
  has_password: boolean;
  last_login_at: Date | null;
  /**
   * Satır sürümü (Postgres xmin): aynı anda düzenleme kontrolü için. Sürücü bigint'i
   * METİN olarak veriyor; servis Number() ile çeviriyor.
   */
  version: string | number;
}

/** Kullanıcının bir rol ataması. Çoklu birim = çoklu satır. */
export interface AssignmentRow {
  user_id: string;
  role_id: string;
  role_name: string;
  unit_id: string | null;
  unit_name: string | null;
  person_types: string[] | null;
}

/** Kullanıcıya özel izin (ek ya da çıkarılan). */
export interface GrantRow {
  user_id: string;
  code: string;
  mode: string;
  expires_at: Date | null;
}

/** Davet kuyruğu satırı. */
export interface PendingRow {
  id: string;
  name: string;
  email: string | null;
  invited_at: Date | null;
  expires_at: Date | null;
  invited_by: string | null;
}

export interface ManagerFilter {
  q?: string;
  status?: 'active' | 'pending' | 'inactive' | 'all';
  packageId?: string;
  parentId?: string;
  /** 'off': 2FA kurmamış (onaylı TOTP yok) */
  twoFactor?: 'off';
}

@Injectable()
export class ManagersRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /**
   * Panel kullanıcıları. Temizlenmiş (purged) kayıtlar gizlenir: kimlik alanları
   * boşaltıldığı için listede anlamsız bir satır olurlar.
   */
  async list(tenantId: string, filter: ManagerFilter): Promise<ManagerRow[]> {
    const parcalar = [sql`u.purged_at IS NULL`];

    if (filter.q) {
      // Aranan metin fold() ile, kolonlar aynı kuralın SQL karşılığıyla katlanır; küçültme
      // yalnız JS tarafında yapılırsa "ILKER" → "ılker" olur ve hiçbir satır bulunmaz.
      const kalip = `%${likeKacir(fold(filter.q))}%`;
      parcalar.push(
        sql`(translate(lower(u.name), ${KATLA_FROM}, ${KATLA_TO}) LIKE ${kalip}
             OR translate(lower(u.email), ${KATLA_FROM}, ${KATLA_TO}) LIKE ${kalip})`,
      );
    }
    if (filter.status && filter.status !== 'all') {
      if (filter.status === 'pending') parcalar.push(sql`u.password IS NULL AND u.status = 'active'`);
      else if (filter.status === 'inactive') parcalar.push(sql`u.status = 'passive'`);
      else parcalar.push(sql`u.password IS NOT NULL AND u.status = 'active'`);
    }
    if (filter.parentId) parcalar.push(sql`u.parent_id = ${filter.parentId}::bigint`);
    if (filter.twoFactor === 'off') {
      parcalar.push(sql`NOT EXISTS (
        SELECT 1 FROM iam.user_totp t WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL
      )`);
    }
    if (filter.packageId) {
      parcalar.push(sql`EXISTS (
        SELECT 1 FROM iam.role_assignments ra
         WHERE ra.user_id = u.id AND ra.role_id = ${filter.packageId}::bigint
      )`);
    }

    const { rows } = await sql<ManagerRow>`
      SELECT u.id::text AS id, u.name, u.email,
             u.parent_id::text AS parent_id, ust.name AS parent_name,
             u.is_super_admin AS is_admin, u.status::text AS status,
             (u.password IS NOT NULL) AS has_password,
             u.last_login_at, u.xmin::text::bigint AS version
        FROM iam.users u
        LEFT JOIN iam.users ust ON ust.id = u.parent_id
       WHERE u.tenant_id = ${tenantId}::bigint
         AND ${sql.join(parcalar, sql` AND `)}
       ORDER BY lower(u.name)
    `.execute(this.db);

    return rows;
  }

  async byId(tenantId: string, id: string): Promise<ManagerRow | null> {
    if (!/^\d+$/.test(id)) return null;
    const { rows } = await sql<ManagerRow>`
      SELECT u.id::text AS id, u.name, u.email,
             u.parent_id::text AS parent_id, ust.name AS parent_name,
             u.is_super_admin AS is_admin, u.status::text AS status,
             (u.password IS NOT NULL) AS has_password,
             u.last_login_at, u.xmin::text::bigint AS version
        FROM iam.users u
        LEFT JOIN iam.users ust ON ust.id = u.parent_id
       WHERE u.tenant_id = ${tenantId}::bigint AND u.id = ${id}::bigint AND u.purged_at IS NULL
    `.execute(this.db);

    return rows[0] ?? null;
  }

  /** Verilen kullanıcıların rol atamaları. Liste için toplu okunur (satır başına sorgu yok). */
  async assignments(tenantId: string, userIds: readonly string[]): Promise<AssignmentRow[]> {
    const sayilar = userIds.filter((x) => /^\d+$/.test(x));
    if (sayilar.length === 0) return [];

    const { rows } = await sql<AssignmentRow>`
      SELECT ra.user_id::text AS user_id, ra.role_id::text AS role_id, r.name AS role_name,
             ra.unit_id::text AS unit_id, cu.name AS unit_name,
             ra.person_types::text[] AS person_types
        FROM iam.role_assignments ra
        JOIN iam.roles r ON r.id = ra.role_id
        LEFT JOIN org.units cu ON cu.id = ra.unit_id
       WHERE r.tenant_id = ${tenantId}::bigint
         AND ra.user_id = ANY(${sayilar}::bigint[])
       ORDER BY cu.name NULLS FIRST, ra.id
    `.execute(this.db);

    return rows;
  }

  /**
   * Verilen birimlerin KAPSADIĞI birimler: kendileri + tüm alt birimleri (ltree `path`).
   * Kapsam ağaç yayılımlıdır — "Merkez" verilmişse Merkez'in altındaki "Üretim" de kapsam
   * içindedir. Üst yöneticinin sınırı hesaplanırken bu genişletilmiş küme kullanılır,
   * yoksa üstü Merkez olan bir yöneticiye Üretim verilemezdi.
   */
  async coveredUnits(tenantId: string, unitIds: readonly string[]): Promise<string[]> {
    const sayilar = unitIds.filter((x) => /^\d+$/.test(x));
    if (sayilar.length === 0) return [];

    const { rows } = await sql<{ id: string }>`
      SELECT alt.id::text AS id
        FROM org.units ust
        JOIN org.units alt ON alt.path <@ ust.path AND alt.tenant_id = ust.tenant_id
       WHERE ust.tenant_id = ${tenantId}::bigint
         AND ust.id = ANY(${sayilar}::bigint[])
       GROUP BY alt.id
    `.execute(this.db);

    return rows.map((r) => r.id);
  }

  /** Paket bu kurumun aktif paketi mi (başka kurumun paketi atanamaz). */
  async packageInTenant(tenantId: string, packageId: string): Promise<boolean> {
    if (!/^\d{1,18}$/.test(packageId)) return false;
    const { rows } = await sql`
      SELECT 1 FROM iam.roles
       WHERE id = ${packageId}::bigint AND tenant_id = ${tenantId}::bigint AND status = 'active'
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Verilen birimlerin HEPSİ bu kurumda mı. Tek yabancı ya da olmayan birim → false. */
  async unitsInTenant(tenantId: string, unitIds: readonly string[]): Promise<boolean> {
    const tekil = [...new Set(unitIds)];
    if (tekil.length === 0) return true;
    if (tekil.some((x) => !/^\d{1,18}$/.test(x))) return false;
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM org.units
       WHERE tenant_id = ${tenantId}::bigint AND id = ANY(${tekil}::bigint[])
    `.execute(this.db);
    return rows[0]?.n === tekil.length;
  }

  /** Verilen paketlerin izin kodları (tekrarsız). Üst yöneticinin sınırı bundan çıkar. */
  async permissionsOfRoles(roleIds: readonly string[]): Promise<string[]> {
    const sayilar = roleIds.filter((x) => /^\d+$/.test(x));
    if (sayilar.length === 0) return [];

    const { rows } = await sql<{ code: string }>`
      SELECT DISTINCT p.name AS code
        FROM iam.role_permissions rp
        JOIN iam.permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = ANY(${sayilar}::bigint[])
    `.execute(this.db);

    return rows.map((r) => r.code);
  }

  /** Kullanıcıya özel izinler: mode = add (ek) / remove (paketten çıkarılan). */
  async grants(userId: string): Promise<GrantRow[]> {
    const { rows } = await sql<GrantRow>`
      SELECT sg.user_id::text AS user_id, p.name AS code, sg.mode, sg.expires_at
        FROM iam.special_grants sg
        JOIN iam.permissions p ON p.id = sg.permission_id
       WHERE sg.user_id = ${userId}::bigint
       ORDER BY p.name
    `.execute(this.db);

    return rows;
  }

  /** Onaylı 2FA kurulumu var mı. */
  async totpEnabled(userId: string): Promise<boolean> {
    const r = await this.db
      .selectFrom('iam.user_totp')
      .select('user_id')
      .where('user_id', '=', userId)
      .where('confirmed_at', 'is not', null)
      .executeTakeFirst();
    return !!r;
  }

  /** Altındaki yöneticiler (hiyerarşi görünümü ve "üst yönetici silinemez" kuralı için). */
  async children(tenantId: string, userId: string): Promise<ManagerRow[]> {
    return this.list(tenantId, { parentId: userId, status: 'all' });
  }

  /**
   * Davet kuyruğu: parolasını henüz kurmamış aktif kullanıcılar. Her birinin EN SON
   * daveti alınır (yeniden davet gönderilmiş olabilir).
   */
  async pending(tenantId: string): Promise<PendingRow[]> {
    const { rows } = await sql<PendingRow>`
      SELECT u.id::text AS id, u.name, u.email,
             t.created_at AS invited_at, t.expires_at, eden.name AS invited_by
        FROM iam.users u
        LEFT JOIN LATERAL (
          SELECT pt.* FROM iam.password_tokens pt
           WHERE pt.user_id = u.id AND pt.purpose = 'invite'
           ORDER BY pt.created_at DESC LIMIT 1
        ) t ON true
        LEFT JOIN iam.users eden ON eden.id = t.created_by
       WHERE u.tenant_id = ${tenantId}::bigint
         AND u.purged_at IS NULL
         AND u.status = 'active'
         AND u.password IS NULL
       ORDER BY t.created_at DESC NULLS LAST, lower(u.name)
    `.execute(this.db);

    return rows;
  }

  /** Kişinin panelde yaptığı işlemler (denetim günlüğünden). */
  async activity(
    tenantId: string,
    userId: string,
  ): Promise<{ at: Date; action: string; subject_type: string | null; subject_id: string | null }[]> {
    const { rows } = await sql<{
      at: Date;
      action: string;
      subject_type: string | null;
      subject_id: string | null;
    }>`
      SELECT a.created_at AS at, a.action, a.subject_type, a.subject_id::text AS subject_id
        FROM audit.log a
       WHERE a.tenant_id = ${tenantId}::bigint AND a.actor_id = ${userId}::bigint
       ORDER BY a.id DESC
       LIMIT 50
    `.execute(this.db);

    return rows;
  }

  /**
   * Kapsam önizlemesi: seçili birim ağaçlarında ve türlerde kaç AKTİF kişi var.
   * Birim listesi boşsa tüm kurum sayılır (kapsam sınırı yok demektir).
   */
  // --- Yazma ---

  /** Ust yonetici ve adminlik. Kurallar serviste; burada yalniz yazma. */
  async setParentAndAdmin(
    trx: Kysely<DB>,
    id: string,
    parentId: string | null,
    isAdmin: boolean,
  ): Promise<void> {
    await sql`
      UPDATE iam.users
         SET parent_id = ${parentId ? sql`${parentId}::bigint` : sql`NULL`},
             is_super_admin = ${isAdmin}
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /** Kullanicinin butun rol atamalarini siler (kapsam yeniden yazilacak). */
  async clearAssignments(trx: Kysely<DB>, userId: string): Promise<void> {
    await sql`DELETE FROM iam.role_assignments WHERE user_id = ${userId}::bigint`.execute(trx);
  }

  /**
   * Tek atama satiri. unitId null = kurum geneli; unit_path da NULL olmak zorunda
   * (semadaki CHECK). person_types bos ise NULL yazilir = tur siniri yok.
   */
  async addAssignment(
    trx: Kysely<DB>,
    veri: {
      userId: string;
      roleId: string;
      unitId: string | null;
      types: readonly string[];
      grantedBy: string;
    },
  ): Promise<void> {
    const birim = veri.unitId
      ? sql`${veri.unitId}::bigint, (SELECT path FROM org.units WHERE id = ${veri.unitId}::bigint)`
      : sql`NULL, NULL`;
    // Rol KODU listesi (people.roles.code). Kodların gerçekten var olduğu serviste
    // doğrulanıyor: dizi elemanına yabancı anahtar konamıyor.
    const turler = veri.types.length > 0 ? sql`${[...veri.types]}::text[]` : sql`NULL`;

    await sql`
      INSERT INTO iam.role_assignments
        (user_id, role_id, unit_id, unit_path, include_descendants, person_types, granted_by)
      VALUES (${veri.userId}::bigint, ${veri.roleId}::bigint, ${birim}, true, ${turler},
              ${veri.grantedBy}::bigint)
    `.execute(trx);
  }

  /** Kullaniciya ozel izinleri (ek ve cikarilan) bastan yazar. */
  async setGrants(
    trx: Kysely<DB>,
    userId: string,
    grantedBy: string,
    satirlar: readonly { code: string; mode: 'add' | 'remove'; expiresAt: Date | null }[],
  ): Promise<void> {
    await sql`DELETE FROM iam.special_grants WHERE user_id = ${userId}::bigint`.execute(trx);

    for (const g of satirlar) {
      await sql`
        INSERT INTO iam.special_grants (user_id, permission_id, reason, granted_by, mode, expires_at)
        SELECT ${userId}::bigint, p.id,
               ${g.mode === 'add' ? 'Panelden ek izin' : 'Paketten cikarildi'},
               ${grantedBy}::bigint, ${g.mode},
               ${g.expiresAt ? sql`${g.expiresAt}::timestamptz` : sql`NULL`}
          FROM iam.permissions p
         WHERE p.name = ${g.code}
      `.execute(trx);
    }
  }

  /** Aktif/pasif. deactivated_at semadaki CHECK geregi durumla birlikte yazilir. */
  async setStatus(trx: Kysely<DB>, id: string, aktif: boolean): Promise<void> {
    await sql`
      UPDATE iam.users
         SET status = ${aktif ? 'active' : 'passive'}::sys.record_status,
             deactivated_at = ${aktif ? sql`NULL` : sql`now()`}
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /** Kurumdaki aktif super admin sayisi ("son admin kapatilamaz" kurali icin). */
  async adminCount(tenantId: string, haricId?: string): Promise<number> {
    const haric = haricId ? sql`AND u.id <> ${haricId}::bigint` : sql``;
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM iam.users u
       WHERE u.tenant_id = ${tenantId}::bigint
         AND u.is_super_admin AND u.status = 'active' AND u.purged_at IS NULL ${haric}
    `.execute(this.db);

    return rows[0]?.n ?? 0;
  }

  /** Verilen kisi, hedefin altinda mi? Hiyerarside dongu engeli. */
  async isDescendant(tenantId: string, id: string, olasiAltId: string): Promise<boolean> {
    const { rows } = await sql<{ var: boolean }>`
      WITH RECURSIVE alt AS (
        SELECT id FROM iam.users WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint
        UNION ALL
        SELECT u.id FROM iam.users u JOIN alt ON u.parent_id = alt.id
      )
      SELECT EXISTS (SELECT 1 FROM alt WHERE id = ${olasiAltId}::bigint) AS "var"
    `.execute(this.db);

    return rows[0]?.var ?? false;
  }

  /** Bekleyen davet baglantilarini harcar (davet iptali). */
  async cancelInvites(trx: Kysely<DB>, userId: string): Promise<void> {
    await sql`
      UPDATE iam.password_tokens SET used_at = now()
       WHERE user_id = ${userId}::bigint AND purpose = 'invite' AND used_at IS NULL
    `.execute(trx);
  }

  async scopeCount(
    tenantId: string,
    unitIds: readonly string[],
    types: readonly string[],
  ): Promise<{ roller: { type: string; n: number }[]; total: number }> {
    const sayilar = unitIds.filter((x) => /^\d+$/.test(x));
    const birim =
      sayilar.length > 0
        ? sql`AND cu.path <@ ANY (
            SELECT array_agg(su.path) FROM org.units su
             WHERE su.id = ANY(${sayilar}::bigint[])
          )`
        : sql``;
    const tur = types.length > 0 ? sql`AND r.code = ANY(${[...types]}::text[])` : sql``;

    // Sayım ROLE göre: çoklu rolde bir kişi birden fazla satırda görünür (hem çalışan
    // hem müşteri). Kapsam ekranı "bu rolde kaç kişi" diye sorduğu için doğrusu bu;
    // toplamı kişi sayısı değildir.
    const { rows } = await sql<{ type: string; n: number }>`
      SELECT r.code AS type, count(DISTINCT p.id)::int AS n
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
        JOIN people.person_roles pr ON pr.person_id = p.id
        JOIN people.roles r ON r.id = pr.role_id
       WHERE p.tenant_id = ${tenantId}::bigint AND p.status = 'active'
       ${birim} ${tur}
       GROUP BY r.code
    `.execute(this.db);

    // Toplam AYRI sorgu: rol kırılımının toplamı kişi sayısı değildir, iki rolü olan
    // kişi iki satırda görünür.
    const { rows: toplam } = await sql<{ n: number }>`
      SELECT count(DISTINCT p.id)::int AS n
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
        JOIN people.person_roles pr ON pr.person_id = p.id
        JOIN people.roles r ON r.id = pr.role_id
       WHERE p.tenant_id = ${tenantId}::bigint AND p.status = 'active'
       ${birim} ${tur}
    `.execute(this.db);

    return { roller: rows, total: toplam[0]?.n ?? 0 };
  }
}
