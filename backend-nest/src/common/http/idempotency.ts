// Aynı isteğin iki kez uygulanmasını engeller (sys.idempotency_keys).
//
// Nerede gerekiyor: içe aktarmanın "Uygula" düğmesi gibi tek seferlik ve pahalı işlemler.
// Tarayıcı isteği yeniden gönderirse (ağ koptu, kullanıcı iki kez bastı) iş TEKRAR
// çalışmaz, ilk sonucun kopyası döner.
//
// Anahtarı istemci üretir ve `Idempotency-Key` başlığında yollar; sözleşmede her iki
// commit ucu bunu gönderiyor (frontend/packages/api/src/imports.ts).
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApiError } from './api-error.js';
import { DATABASE } from '../../db/db.module.js';
import type { Database } from '../../db/kysely.js';

/** Gövdenin özeti: aynı anahtarla BAŞKA bir istek gelirse fark edilsin. */
export const requestHash = (deger: unknown): Buffer =>
  createHash('sha256').update(JSON.stringify(deger ?? null)).digest();

@Injectable()
export class IdempotencyService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * Anahtar ilk kez görülüyorsa `is` çalıştırılır ve sonucu saklanır; aynı anahtar ikinci
   * kez gelirse iş yapılmaz, saklanan sonuç döner.
   *
   * İki hata durumu:
   *   - aynı anahtar, farklı gövde → 409 (istemci anahtarı tekrar kullanmış)
   *   - iş hâlâ sürüyor (sonuç boş) → 409 (eşzamanlı ikinci istek)
   *
   * `is` hata atarsa anahtar SİLİNİR: kullanıcı düzeltip yeniden deneyebilsin.
   */
  async run<T>(tenantId: string, key: string, hash: Buffer, is: () => Promise<T>): Promise<T> {
    const yeni = await this.db
      .insertInto('sys.idempotency_keys')
      .values({ tenant_id: tenantId, key, request_hash: hash })
      .onConflict((oc) => oc.columns(['tenant_id', 'key']).doNothing())
      .executeTakeFirst();

    if ((yeni?.numInsertedOrUpdatedRows ?? 0n) === 0n) {
      const duran = await this.db
        .selectFrom('sys.idempotency_keys')
        .select(['request_hash', 'response'])
        .where('tenant_id', '=', tenantId)
        .where('key', '=', key)
        .executeTakeFirst();

      if (!duran || !duran.request_hash.equals(hash)) {
        throw new ApiError(HttpStatus.CONFLICT, 'IDEMPOTENCY_MISMATCH');
      }
      if (duran.response === null) {
        throw new ApiError(HttpStatus.CONFLICT, 'IDEMPOTENCY_IN_PROGRESS');
      }
      return duran.response as T;
    }

    try {
      const sonuc = await is();
      await this.db
        .updateTable('sys.idempotency_keys')
        .set({ response: JSON.stringify(sonuc) as never })
        .where('tenant_id', '=', tenantId)
        .where('key', '=', key)
        .execute();
      return sonuc;
    } catch (err) {
      await this.db
        .deleteFrom('sys.idempotency_keys')
        .where('tenant_id', '=', tenantId)
        .where('key', '=', key)
        .execute();
      throw err;
    }
  }
}
