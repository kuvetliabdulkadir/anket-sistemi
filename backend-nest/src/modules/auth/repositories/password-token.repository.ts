// Davet / sıfırlama bağlantılarının SQL'i.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { TokenAmaci } from '../lib/password-token.js';

/** Bağlantı doğrulandığında elde edilen kayıt. */
export interface TokenKaydi {
  id: string;
  userId: string;
  tenantId: string;
  purpose: TokenAmaci;
  /** Ekranda "Merhaba X" demek için. */
  name: string;
  email: string | null;
  /** Kullanıcı daha önce parola kurmuş mu (davet mi, sıfırlama mı anlaşılsın). */
  hasPassword: boolean;
}

@Injectable()
export class PasswordTokenRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /**
   * Yeni bağlantı yazar. Aynı kullanıcının kullanılmamış eski bağlantıları geçersiz olur:
   * her zaman tek geçerli bağlantı bulunsun, eski e-postadaki bağlantı çalışmasın.
   */
  async create(
    trx: Kysely<DB>,
    userId: string,
    hash: Buffer,
    purpose: TokenAmaci,
    expiresAt: Date,
    createdBy: string | null,
  ): Promise<void> {
    await trx
      .updateTable('iam.password_tokens')
      .set({ used_at: new Date() })
      .where('user_id', '=', userId)
      .where('used_at', 'is', null)
      .execute();

    await trx
      .insertInto('iam.password_tokens')
      .values({
        user_id: userId,
        token_hash: hash,
        purpose,
        expires_at: expiresAt,
        created_by: createdBy,
      })
      .execute();
  }

  /** Geçerli (kullanılmamış, süresi geçmemiş) bağlantıyı bulur. */
  async findValid(hash: Buffer): Promise<TokenKaydi | null> {
    const satir = await this.db
      .selectFrom('iam.password_tokens as pt')
      .innerJoin('iam.users as u', 'u.id', 'pt.user_id')
      .select([
        'pt.id as id',
        'pt.user_id as userId',
        'pt.purpose as purpose',
        'u.tenant_id as tenantId',
        'u.name as name',
        'u.email as email',
      ])
      .select((eb) => eb('u.password', 'is not', null).as('hasPassword'))
      .where('pt.token_hash', '=', hash)
      .where('pt.used_at', 'is', null)
      .where('pt.expires_at', '>', new Date())
      // Pasife alınmış veya temizlenmiş kullanıcının bağlantısı çalışmaz.
      .where('u.status', '=', 'active')
      .where('u.purged_at', 'is', null)
      .executeTakeFirst();

    if (!satir) return null;
    // Kysely SqlBool (boolean | number) döndürüyor; tek biçime çeviriyoruz.
    return { ...satir, purpose: satir.purpose as TokenAmaci, hasPassword: Boolean(satir.hasPassword) };
  }

  /**
   * Bağlantıyı harcar. Aynı bağlantı iki istekte birden kullanılmasın diye
   * "yalnız kullanılmamışsa güncelle" koşulu var; 0 satır dönerse yarışı diğeri kazanmış.
   */
  async use(trx: Kysely<DB>, id: string): Promise<boolean> {
    const sonuc = await trx
      .updateTable('iam.password_tokens')
      .set({ used_at: new Date() })
      .where('id', '=', id)
      .where('used_at', 'is', null)
      .executeTakeFirst();

    return Number(sonuc.numUpdatedRows) === 1;
  }

  /** E-postadan kullanıcı (parolamı unuttum için). */
  /** Parola e-postası için: ad, adres ve kurum adı (Genel ayarlardaki ad; yoksa kiracı adı). */
  async postaBilgisi(
    userId: string,
  ): Promise<{ tenantId: string; name: string; email: string | null; kurum: string } | null> {
    const { rows } = await sql<{ tenantId: string; name: string; email: string | null; kurum: string }>`
      SELECT u.tenant_id::text AS "tenantId", u.name, u.email,
             coalesce(nullif(s.value #>> '{}', ''), t.name) AS kurum
        FROM iam.users u
        JOIN sys.tenants t ON t.id = u.tenant_id
        LEFT JOIN sys.settings s ON s.tenant_id = u.tenant_id AND s.key = 'general.company_name'
       WHERE u.id = ${userId}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  async findUserByEmail(email: string): Promise<{ id: string; tenantId: string } | null> {
    const satirlar = await this.db
      .selectFrom('iam.users')
      .select(['id', 'tenant_id as tenantId'])
      .where((eb) => eb(eb.fn('lower', ['email']), '=', email.toLowerCase()))
      .where('status', '=', 'active')
      .where('purged_at', 'is', null)
      .limit(2)
      .execute();

    // Birden fazla kiracıda aynı e-posta varsa hangisi olduğu belirsiz: hiçbiri.
    return satirlar.length === 1 ? satirlar[0]! : null;
  }

  /**
   * Yeniden davet edilebilir mi: kullanıcı BU kiracıda, aktif, temizlenmemiş ve parolasız olmalı.
   * id sayı değilse de false döner (bigint dönüşümü 500 üretmesin).
   */
  async invitable(tenantId: string, userId: string): Promise<boolean> {
    if (!/^\d{1,18}$/.test(userId)) return false;
    const satir = await this.db
      .selectFrom('iam.users')
      .select('id')
      .where('tenant_id', '=', tenantId)
      .where('id', '=', userId)
      .where('status', '=', 'active')
      .where('purged_at', 'is', null)
      // Yalnız parolasını henüz kurmamış (bekleyen) hesap: parolası olana davet bağlantısı
      // üretmek, çağıranın o hesabın parolasını değiştirip içine girmesi demekti
      .where('password', 'is', null)
      .executeTakeFirst();
    return satir != null;
  }

  /** Yeni kullanıcı (parolasız). Davet bağlantısı ayrıca üretilir. */
  async createUser(
    trx: Kysely<DB>,
    tenantId: string,
    name: string,
    email: string,
  ): Promise<string> {
    const satir = await trx
      .insertInto('iam.users')
      .values({ tenant_id: tenantId, name, email })
      .returning('id')
      .executeTakeFirstOrThrow();

    return satir.id;
  }

  /** Aynı kiracıda bu e-posta kullanılıyor mu. */
  async emailTaken(tenantId: string, email: string): Promise<boolean> {
    const satir = await this.db
      .selectFrom('iam.users')
      .select('id')
      .where('tenant_id', '=', tenantId)
      .where((eb) => eb(eb.fn('lower', ['email']), '=', email.toLowerCase()))
      .executeTakeFirst();

    return satir != null;
  }

  /** Davet/sıfırlama sonrası: parolayı yaz, kilidi ve sayaçları temizle. */
  async setPassword(trx: Kysely<DB>, userId: string, ozet: string): Promise<void> {
    await trx
      .updateTable('iam.users')
      .set({
        password: ozet,
        password_changed_at: new Date(),
        must_change_password: false,
        failed_login_count: 0,
        locked_until: null,
      })
      .where('id', '=', userId)
      .execute();
  }

  /** Parola kurulunca kullanıcının bütün oturumları kapatılır. */
  async revokeAllSessions(trx: Kysely<DB>, userId: string): Promise<void> {
    await trx
      .updateTable('iam.sessions')
      .set({ revoked_at: new Date() })
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .execute();
  }
}
