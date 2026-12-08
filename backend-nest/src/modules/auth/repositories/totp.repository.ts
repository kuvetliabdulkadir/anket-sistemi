// TOTP ve kurtarma kodlarının SQL'i.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface TotpKayit {
  secretEnc: Buffer;
  confirmedAt: Date | null;
  lastStep: string | null;
}

@Injectable()
export class TotpRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Ayarlar → Genel → şirket adı (doğrulama uygulamasında görünür); yoksa null. */
  async sirketAdi(tenantId: string): Promise<string | null> {
    const { rows } = await sql<{ ad: string | null }>`
      SELECT value #>> '{}' AS ad FROM sys.settings
       WHERE tenant_id = ${tenantId}::bigint AND key = 'general.company_name'
    `.execute(this.db);
    return rows[0]?.ad ?? null;
  }

  /** Hesap kilidi (parola + yanlış kod sayacı). Kod adımları da buna uyar (28 Kasım güvenlik). */
  async lockedUntil(userId: string): Promise<Date | null> {
    const satir = await this.db
      .selectFrom('iam.users')
      .select('locked_until')
      .where('id', '=', userId)
      .executeTakeFirst();
    return satir?.locked_until ?? null;
  }

  async get(userId: string): Promise<TotpKayit | null> {
    const satir = await this.db
      .selectFrom('iam.user_totp')
      .select(['secret_enc as secretEnc', 'confirmed_at as confirmedAt', 'last_step as lastStep'])
      .where('user_id', '=', userId)
      .executeTakeFirst();

    return satir ?? null;
  }

  /**
   * Kurulumu yazar. Yarım kalmış (onaylanmamış) kurulum varsa üzerine yazılır:
   * kullanıcı QR'ı okumayı bırakıp baştan başlayabilsin.
   */
  async upsertSetup(trx: Kysely<DB>, userId: string, secretEnc: Buffer): Promise<boolean> {
    // GÜVENLİK: onaylı kurulumun üzerine YAZILMAZ (where confirmed_at is null). Yoksa açık
    // oturumu ele geçiren biri kod sormadan 2FA'yı sıfırlayıp kendi telefonunu tanımlardı.
    // Servis bunu önceden kontrol ediyor; buradaki koşul yarış durumuna karşı ikinci kilit.
    // @returns false: onaylı kurulum var, hiçbir şey yazılmadı.
    const sonuc = await trx
      .insertInto('iam.user_totp')
      .values({ user_id: userId, secret_enc: secretEnc })
      .onConflict((oc) =>
        oc
          .column('user_id')
          .doUpdateSet({ secret_enc: secretEnc, confirmed_at: null, last_step: null })
          .where('iam.user_totp.confirmed_at', 'is', null),
      )
      .returning('user_id')
      .executeTakeFirst();
    return sonuc != null;
  }

  /** Bu oturumda kaç kez yanlış kod girildi (denetim kaydından sayılır; oturum ömrü 8 saat). */
  async countFailedCodes(tenantId: string, sessionId: string): Promise<number> {
    const satir = await this.db
      .selectFrom('audit.log')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('tenant_id', '=', tenantId)
      .where('action', 'in', ['auth.totp_failed', 'auth.stepup_failed'])
      .where('subject_type', '=', 'session')
      .where('subject_id', '=', sessionId)
      .where('created_at', '>', new Date(Date.now() - 8 * 60 * 60 * 1000))
      .executeTakeFirst();
    return Number(satir?.n ?? 0);
  }

  /**
   * Yanlış kodu hesabın hatalı deneme sayacına işler; sınıra gelince hesabı kilitler.
   * Parola hatasıyla AYNI sayaç ve aynı kilit (auth.repository.registerFailedLogin).
   */
  async registerFailedCode(
    trx: Kysely<DB>,
    userId: string,
    sinir: number,
    kilitDakika: number,
  ): Promise<void> {
    await trx
      .updateTable('iam.users')
      .set({
        failed_login_count: sql<number>`failed_login_count + 1`,
        locked_until: sql<Date | null>`CASE WHEN failed_login_count + 1 >= ${sinir}
          THEN now() + (${kilitDakika} || ' minutes')::interval ELSE locked_until END`,
      })
      .where('id', '=', userId)
      .execute();
  }

  /** Kod doğrulandı: hatalı deneme sayacı ve kilit sıfırlanır. */
  async resetFailedCount(trx: Kysely<DB>, userId: string): Promise<void> {
    await trx
      .updateTable('iam.users')
      .set({ failed_login_count: 0, locked_until: null })
      .where('id', '=', userId)
      .execute();
  }

  /** Tek oturum kuralı: giriş tamamlanınca kullanıcının diğer açık oturumlarını kapatır. */
  async revokeOtherSessions(trx: Kysely<DB>, userId: string, keepSessionId: string): Promise<void> {
    await trx
      .updateTable('iam.sessions')
      .set({ revoked_at: new Date() })
      .where('user_id', '=', userId)
      .where('id', '!=', keepSessionId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  /** Oturumu kapatır (çok fazla yanlış kod). */
  async revokeSession(trx: Kysely<DB>, sessionId: string): Promise<void> {
    await trx
      .updateTable('iam.sessions')
      .set({ revoked_at: new Date() })
      .where('id', '=', sessionId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  /** Kurulumu onaylar (artık giriş sırasında kod istenecek). */
  async confirm(trx: Kysely<DB>, userId: string, timeStep: number): Promise<void> {
    await trx
      .updateTable('iam.user_totp')
      .set({ confirmed_at: new Date(), last_step: String(timeStep) })
      .where('user_id', '=', userId)
      .execute();
  }

  /**
   * Kabul edilen zaman adımını kaydeder: aynı kod ikinci kez kullanılamaz. Koşullu yazım
   * (güvenlik raporu D10): aynı kod eşzamanlı iki istekte gelirse yalnız biri kabul edilir.
   * @returns false: bu adım (ya da sonrası) zaten kullanılmış.
   */
  async setLastStep(trx: Kysely<DB>, userId: string, timeStep: number): Promise<boolean> {
    const r = await trx
      .updateTable('iam.user_totp')
      .set({ last_step: String(timeStep) })
      .where('user_id', '=', userId)
      .where((eb) => eb.or([eb('last_step', 'is', null), eb('last_step', '<', String(timeStep))]))
      .executeTakeFirst();
    return Number(r.numUpdatedRows) > 0;
  }

  /** TOTP'yi tamamen kaldırır (kurtarma kodları dahil). */
  async remove(trx: Kysely<DB>, userId: string): Promise<void> {
    await trx.deleteFrom('iam.totp_recovery_codes').where('user_id', '=', userId).execute();
    await trx.deleteFrom('iam.user_totp').where('user_id', '=', userId).execute();
  }

  /** Kurtarma kodlarını baştan yazar (eskiler geçersiz olur). */
  async replaceRecoveryCodes(trx: Kysely<DB>, userId: string, ozetler: Buffer[]): Promise<void> {
    await trx.deleteFrom('iam.totp_recovery_codes').where('user_id', '=', userId).execute();
    if (ozetler.length === 0) return;
    await trx
      .insertInto('iam.totp_recovery_codes')
      .values(ozetler.map((code_hash) => ({ user_id: userId, code_hash })))
      .execute();
  }

  /** Kullanılmamış kurtarma kodu sayısı. */
  async recoveryLeft(userId: string): Promise<number> {
    const r = await this.db
      .selectFrom('iam.totp_recovery_codes')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('user_id', '=', userId)
      .where('used_at', 'is', null)
      .executeTakeFirst();
    return Number(r?.n ?? 0);
  }

  /** Aynı kiracıdaki kullanıcı (yöneticinin 2FA sıfırlaması için); yoksa null. */
  async tenantUser(tenantId: string, userId: string): Promise<{ id: string; name: string } | null> {
    if (!/^\d{1,18}$/.test(userId)) return null;
    const r = await this.db
      .selectFrom('iam.users')
      .select(['id', 'name'])
      .where('tenant_id', '=', tenantId)
      .where('id', '=', userId)
      .where('purged_at', 'is', null)
      .executeTakeFirst();
    return r ? { id: String(r.id), name: r.name } : null;
  }

  /** Kullanıcının tüm açık oturumları kapanır (2FA sıfırlanınca). */
  async revokeAllSessions(trx: Kysely<DB>, userId: string): Promise<void> {
    await trx
      .updateTable('iam.sessions')
      .set({ revoked_at: new Date() })
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  /** Kullanılmamış kurtarma kodlarının özetleri. */
  async unusedRecoveryCodes(userId: string): Promise<{ id: string; codeHash: Buffer }[]> {
    return this.db
      .selectFrom('iam.totp_recovery_codes')
      .select(['id', 'code_hash as codeHash'])
      .where('user_id', '=', userId)
      .where('used_at', 'is', null)
      .execute();
  }

  /**
   * Kurtarma kodunu harcar. Aynı kod iki istekte birden kullanılmasın diye
   * "yalnız kullanılmamışsa güncelle" koşulu var; etkilenen satır 0 ise kod zaten harcanmış.
   */
  async useRecoveryCode(trx: Kysely<DB>, id: string): Promise<boolean> {
    const sonuc = await trx
      .updateTable('iam.totp_recovery_codes')
      .set({ used_at: new Date() })
      .where('id', '=', id)
      .where('used_at', 'is', null)
      .executeTakeFirst();

    return Number(sonuc.numUpdatedRows) === 1;
  }

  async countUnusedRecoveryCodes(userId: string): Promise<number> {
    const satir = await this.db
      .selectFrom('iam.totp_recovery_codes')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('user_id', '=', userId)
      .where('used_at', 'is', null)
      .executeTakeFirst();

    return Number(satir?.n ?? 0);
  }

  /** Girişi tamamlar: oturum artık yetkili, step-up da tazelenir. */
  async completeSession(trx: Kysely<DB>, sessionId: string): Promise<void> {
    await trx
      .updateTable('iam.sessions')
      .set({ totp_pending: false, stepup_at: new Date() })
      .where('id', '=', sessionId)
      .execute();
  }

  /** Hassas işlem öncesi yeniden doğrulama zamanını tazeler. Kod pencereden girildiği için
   *  code_stepup_at da yazılır (ham indirme yalnız buna güvenir, girişteki kod sayılmaz). */
  async touchStepup(trx: Kysely<DB>, sessionId: string): Promise<void> {
    const simdi = new Date();
    await trx
      .updateTable('iam.sessions')
      .set({ stepup_at: simdi, code_stepup_at: simdi })
      .where('id', '=', sessionId)
      .execute();
  }
}
