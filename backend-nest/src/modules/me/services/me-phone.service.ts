// Oturum sahibinin kendi telefonu (Faz 3 / 3.12, plan K3): gönderim sihirbazındaki ve otomasyondaki
// "test SMS'i" bu numaraya gider. Numara kişilerdeki gibi şifreli; açık hâli saklanmaz, yalnız son 4 hane.
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { ApiError } from '../../../common/http/api-error.js';
import { normPhone } from '../../../common/text/phone.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';

@Injectable()
export class MePhoneService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly crypto: PeopleCryptoService,
  ) {}

  /** null → telefonu kaldırır. Geçersiz numara 422 VALIDATION { phone: 'invalid' }. */
  async set(
    userId: string,
    ham: string | null,
  ): Promise<{ phoneLast4: string | null }> {
    const tel = ham === null || ham.trim() === '' ? null : normPhone(ham);
    if (ham && ham.trim() && !tel)
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
        phone: 'invalid',
      });
    await sql`
      UPDATE iam.users SET phone_enc = ${tel ? this.crypto.encryptPhone(tel) : null}, phone_last4 = ${tel ? tel.slice(-4) : null}
       WHERE id = ${userId}::bigint
    `.execute(this.db);
    return { phoneLast4: tel ? tel.slice(-4) : null };
  }
}
