// Auth modülünün SQL'i. Kural: repository SQL bilir, HTTP bilmez.
// Transaction açmak servisin işi; buradaki metotlar dışarıdan verilen bağlantıyı kullanır.
import { AKSIYON_AYARI } from '../../../common/security/feature-flags.js';
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { ScopeRow } from '../lib/scope.js';

/** Girişte parola doğrulamak için gereken alanlar. */
export interface LoginUser {
  id: string;
  tenant_id: string;
  name: string;
  email: string | null;
  password: string | null;
  must_change_password: boolean;
  failed_login_count: number;
  locked_until: Date | null;
  is_super_admin: boolean;
  status: 'active' | 'passive';
  /** TOTP kurulu ve onaylı mı (girişte kod istenecek mi). */
  totpConfirmed: boolean;
}

/** Oturum doğrulandığında guard'ın elde ettiği kullanıcı. */
export interface SessionUser {
  sessionId: string;
  userId: string;
  tenantId: string;
  name: string;
  /** QR etiketinde kullanılır; temizlenmiş kayıtta null olabilir. */
  email: string | null;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  stepupAt: Date | null;
  /** Kod penceresinden girilen son kod (girişteki sayılmaz); ham indirme buna bakar. */
  codeStepupAt: Date | null;
  /** TOTP kurulu ve onaylı mı. */
  totpConfirmed: boolean;
  /** Parola doğru ama kod bekleniyor: oturum henüz yetkili değil. */
  totpPending: boolean;
}

@Injectable()
export class AuthRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Transaction açar; servis iş kurallarını bunun içinde yürütür. */
  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /**
   * E-postadan kullanıcıyı bulur.
   * Tek kiracılı kurulum: e-posta kiracı içinde tekil, bu yüzden tüm kiracılarda aranır ve
   * birden fazla eşleşirse hangisi olduğu belirsiz sayılıp null döner (Faz 7'de kiracı alan
   * adından çözülecek).
   * Transaction almaz: giriş başarısız olduğunda geri alınacak bir şey yok.
   */
  async findUserByEmail(email: string): Promise<LoginUser | null> {
    const satirlar = await this.db
      .selectFrom('iam.users')
      .select([
        'id',
        'tenant_id',
        'name',
        'email',
        'password',
        'must_change_password',
        'failed_login_count',
        'locked_until',
        'is_super_admin',
        'status',
      ])
      // TOTP onaylı mı: girişin ikinci adımının gerekip gerekmediği buna bağlı.
      .select((eb) =>
        eb
          .exists(
            eb
              .selectFrom('iam.user_totp as t')
              .select('t.user_id')
              .whereRef('t.user_id', '=', 'iam.users.id')
              .where('t.confirmed_at', 'is not', null),
          )
          .as('totpConfirmed'),
      )
      .where(sql<boolean>`lower(email) = lower(${email})`)
      .where('purged_at', 'is', null)
      .limit(2)
      .execute();

    return satirlar.length === 1 ? (satirlar[0] as LoginUser) : null;
  }

  /** Hatalı deneme sayacını artırır; sınıra gelince kilidi yazar. Kalan kilidi döner. */
  async registerFailedLogin(
    trx: Kysely<DB>,
    userId: string,
    sinir: number,
    kilitDakika: number,
  ): Promise<Date | null> {
    const satir = await trx
      .updateTable('iam.users')
      .set({
        failed_login_count: sql<number>`failed_login_count + 1`,
        locked_until: sql<Date | null>`CASE WHEN failed_login_count + 1 >= ${sinir}
          THEN now() + (${kilitDakika} || ' minutes')::interval ELSE locked_until END`,
      })
      .where('id', '=', userId)
      .returning('locked_until')
      .executeTakeFirst();

    return satir?.locked_until ?? null;
  }

  /**
   * Giriş başarılı: son giriş zamanı yazılır; sayaç ve kilit sıfırlanır.
   * @param sayaciSifirla false: parola doğru ama 2FA kodu bekleniyor. Sayaç o zaman
   *   SIFIRLANMAZ (kod doğrulanınca sıfırlanır); yoksa parolayı bilen biri her girişte
   *   sayacı sıfırlayıp 2FA kodunu sınırsız deneyebilirdi.
   */
  async registerSuccessfulLogin(
    trx: Kysely<DB>,
    userId: string,
    sayaciSifirla = true,
  ): Promise<void> {
    await trx
      .updateTable('iam.users')
      .set(
        sayaciSifirla
          ? { failed_login_count: 0, locked_until: null, last_login_at: new Date() }
          : { last_login_at: new Date() },
      )
      .where('id', '=', userId)
      .execute();
  }

  /**
   * Yeni oturum açar, çerezde duracak id'yi döner.
   * @param totpPending true ise oturum yalnız kod doğrulama ve çıkış için geçerli.
   */
  async createSession(
    trx: Kysely<DB>,
    userId: string,
    expiresAt: Date,
    ip: string | null,
    userAgent: string | null,
    totpPending = false,
  ): Promise<string> {
    const satir = await trx
      .insertInto('iam.sessions')
      .values({
        user_id: userId,
        expires_at: expiresAt,
        ip,
        user_agent: userAgent,
        totp_pending: totpPending,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    return satir.id;
  }

  /**
   * Çerezdeki id ile oturumu doğrular ve son görülme zamanını günceller.
   * Süresi geçmiş, kapatılmış oturum ve pasif kullanıcı null döner.
   */
  async touchSession(sessionId: string): Promise<SessionUser | null> {
    const satir = await this.db
      .updateTable('iam.sessions as s')
      .set({ last_seen_at: new Date() })
      .where('s.id', '=', sessionId)
      .where('s.revoked_at', 'is', null)
      .where('s.expires_at', '>', new Date())
      .returning([
        's.id as sessionId',
        's.user_id as userId',
        's.stepup_at as stepupAt',
        's.code_stepup_at as codeStepupAt',
        's.totp_pending as totpPending',
      ])
      .executeTakeFirst();

    if (!satir) return null;

    const kullanici = await this.db
      .selectFrom('iam.users as u')
      .leftJoin('iam.user_totp as t', (j) =>
        j.onRef('t.user_id', '=', 'u.id').on('t.confirmed_at', 'is not', null),
      )
      .select([
        'u.tenant_id as tenantId',
        'u.name as name',
        'u.email as email',
        'u.is_super_admin as isSuperAdmin',
        'u.must_change_password as mustChangePassword',
        't.user_id as totpUserId',
      ])
      .where('u.id', '=', satir.userId)
      .where('u.status', '=', 'active')
      .where('u.purged_at', 'is', null)
      .executeTakeFirst();

    if (!kullanici) return null;

    return {
      sessionId: satir.sessionId,
      userId: satir.userId,
      tenantId: kullanici.tenantId,
      name: kullanici.name,
      email: kullanici.email,
      isSuperAdmin: kullanici.isSuperAdmin,
      mustChangePassword: kullanici.mustChangePassword,
      stepupAt: satir.stepupAt,
      codeStepupAt: satir.codeStepupAt,
      totpConfirmed: kullanici.totpUserId != null,
      totpPending: satir.totpPending,
    };
  }

  /** Bu oturumda son 8 saatte yanlış mevcut parolayla reddedilen parola değiştirme sayısı (O8). */
  async countFailedPasswordChanges(tenantId: string, sessionId: string): Promise<number> {
    const satir = await this.db
      .selectFrom('audit.log')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('tenant_id', '=', tenantId)
      .where('action', '=', 'auth.password_change_failed')
      .where('subject_type', '=', 'session')
      .where('subject_id', '=', sessionId)
      .where('created_at', '>', new Date(Date.now() - 8 * 60 * 60 * 1000))
      .executeTakeFirst();
    return Number(satir?.n ?? 0);
  }

  /** Tek oturumu kapatır (çıkış). */
  async revokeSession(trx: Kysely<DB>, sessionId: string): Promise<void> {
    await trx
      .updateTable('iam.sessions')
      .set({ revoked_at: new Date() })
      .where('id', '=', sessionId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  /** Kullanıcının diğer bütün oturumlarını kapatır (parola değişiminde). */
  /** Kullanıcının diğer "kod bekliyor" oturumlarını kapatır; tamamlanmış oturuma dokunmaz. */
  async revokeOtherPendingSessions(trx: Kysely<DB>, userId: string, haricSessionId: string): Promise<void> {
    await trx
      .updateTable('iam.sessions')
      .set({ revoked_at: new Date() })
      .where('user_id', '=', userId)
      .where('id', '!=', haricSessionId)
      .where('totp_pending', '=', true)
      .where('revoked_at', 'is', null)
      .execute();
  }

  async revokeOtherSessions(trx: Kysely<DB>, userId: string, haricSessionId: string): Promise<void> {
    await trx
      .updateTable('iam.sessions')
      .set({ revoked_at: new Date() })
      .where('user_id', '=', userId)
      .where('id', '!=', haricSessionId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  /** Parola değiştirme: özet yazılır, "ilk girişte değiştir" bayrağı düşer. */
  async updatePassword(trx: Kysely<DB>, userId: string, ozet: string): Promise<void> {
    await trx
      .updateTable('iam.users')
      .set({
        password: ozet,
        must_change_password: false,
        password_changed_at: new Date(),
      })
      .where('id', '=', userId)
      .execute();
  }

  /** Parola değiştirmede mevcut parolayı doğrulamak için. */
  async getPasswordHash(userId: string): Promise<string | null> {
    const satir = await this.db
      .selectFrom('iam.users')
      .select('password')
      .where('id', '=', userId)
      .executeTakeFirst();

    return satir?.password ?? null;
  }

  /** Rol atamalarından gelen izinler (ve rol adı). Süresi geçmiş atama sayılmaz. */
  async getRolePermissions(userId: string): Promise<{ rolAdi: string; kod: string | null }[]> {
    return this.db
      .selectFrom('iam.role_assignments as ra')
      .innerJoin('iam.roles as r', 'r.id', 'ra.role_id')
      // Kurum izolasyonu: başka kurumun paketi (yanlışlıkla yazılmış olsa bile) sayılmaz.
      .innerJoin('iam.users as u', (j) => j.onRef('u.id', '=', 'ra.user_id').onRef('u.tenant_id', '=', 'r.tenant_id'))
      .leftJoin('iam.role_permissions as rp', 'rp.role_id', 'r.id')
      .leftJoin('iam.permissions as p', 'p.id', 'rp.permission_id')
      // İzin kodu iam.permissions.name kolonunda duruyor (ör. 'report.view').
      .select(['r.name as rolAdi', 'p.name as kod'])
      .where('ra.user_id', '=', userId)
      .where('r.status', '=', 'active')
      .where((eb) => eb.or([eb('ra.expires_at', 'is', null), eb('ra.expires_at', '>', new Date())]))
      .execute();
  }

  /** Kullanıcıya özel izinler (iam.special_grants): add = ek, remove = paketten çıkarılan.
   *  Süresi geçmiş olanlar atlanır. */
  async getSpecialGrants(
    userId: string,
  ): Promise<{ kod: string; mode: string; expiresAt: Date | null }[]> {
    return this.db
      .selectFrom('iam.special_grants as sg')
      .innerJoin('iam.permissions as p', 'p.id', 'sg.permission_id')
      .select(['p.name as kod', 'sg.mode as mode', 'sg.expires_at as expiresAt'])
      .where('sg.user_id', '=', userId)
      .where((eb) => eb.or([eb('sg.expires_at', 'is', null), eb('sg.expires_at', '>', new Date())]))
      .execute();
  }

  /**
   * Bu IP'den son 90 günde bu hesapla başarılı (tamamlanmış) giriş yapılmış mı (işlem günlüğünden; oturumlar
   * gece silinir). Kilitli hesapta bilinen ağdan gelen giriş kilide takılmaz (dışarıdan kilit DoS'u).
   */
  async knownLoginIp(tenantId: string, userId: string, ip: string | null): Promise<boolean> {
    if (!ip) return false;
    const { rows } = await sql<{ var: boolean }>`
      SELECT EXISTS (
        SELECT 1 FROM audit.log
         WHERE tenant_id = ${tenantId}::bigint AND created_at > now() - interval '90 days'
           AND actor_id = ${userId}::bigint AND ip = ${ip}::inet
           -- Yalnız TAMAMLANMIŞ giriş: 2FA beklenen girişin parola adımı sayılmaz (yoksa parolayı
           -- bilen biri kendi IP'sini "bilinen" yapıp kilide rağmen kod denemeye devam ederdi)
           AND ((action = 'auth.login' AND coalesce(meta->>'pending', '') <> 'totp')
                OR action IN ('auth.totp_verified', 'auth.totp_recovery_used'))
      ) AS var
    `.execute(this.db);
    return rows[0]?.var ?? false;
  }

  /** Kullanıcının kurumunda aksiyonlar kapatılmış mı (sys.settings features.actions = false). */
  async aksiyonKapali(userId: string): Promise<boolean> {
    const { rows } = await sql<{ kapali: boolean }>`
      SELECT EXISTS (
        SELECT 1 FROM sys.settings s JOIN iam.users u ON u.tenant_id = s.tenant_id
         WHERE u.id = ${userId}::bigint AND s.key = ${AKSIYON_AYARI} AND s.value = 'false'::jsonb
      ) AS kapali
    `.execute(this.db);
    return rows[0]?.kapali ?? false;
  }

  /** Kapsam satırları: hangi birim, alt birimler dahil mi, anket sınırı var mı. */
  async getScopeRows(userId: string): Promise<ScopeRow[]> {
    const satirlar = await this.db
      .selectFrom('iam.role_assignments as ra')
      .innerJoin('iam.roles as r', 'r.id', 'ra.role_id')
      // Kurum izolasyonu: başka kurumun paketi (yanlışlıkla yazılmış olsa bile) sayılmaz.
      .innerJoin('iam.users as u', (j) => j.onRef('u.id', '=', 'ra.user_id').onRef('u.tenant_id', '=', 'r.tenant_id'))
      .select([
        'ra.unit_path as unitPath',
        'ra.include_descendants as includeDescendants',
        'ra.survey_scope as surveyScope',
        'ra.person_types as personTypes',
      ])
      .where('ra.user_id', '=', userId)
      .where('r.status', '=', 'active')
      .where((eb) => eb.or([eb('ra.expires_at', 'is', null), eb('ra.expires_at', '>', new Date())]))
      .execute();

    return satirlar.map((s) => ({
      unitPath: s.unitPath,
      includeDescendants: s.includeDescendants,
      surveyScope: s.surveyScope,
      personTypes: (s.personTypes as string[] | null) ?? null,
    }));
  }
}
