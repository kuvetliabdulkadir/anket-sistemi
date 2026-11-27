// "Abonelikten çık" (çok kanallı 4. adım): e-posta davetinin altındaki bağlantı. Girişsiz.
//   GET  /api/abonelik/:token  → { emailOk }   (sayfa durumu gösterir; HİÇBİR ŞEY değiştirmez)
//   POST /api/abonelik/:token  → kişinin e-posta izni kapanır + denetim kaydı (tekrar zararsız)
// Kişinin adı / anketi / kurumu dönmez: bağlantıyı ele geçiren kimseye bilgi vermez.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql } from 'kysely';
import { Inject } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import {
  abonelikKisi,
  abonelikLinki,
  abonelikToken,
} from '../lib/unsubscribe-link.js';

const gecersiz = () =>
  new ApiError(HttpStatus.NOT_FOUND, 'UNSUBSCRIBE_INVALID');

@Injectable()
export class UnsubscribeService {
  private anahtar?: Buffer;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly cfg: ConfigService,
  ) {}

  private key(): Buffer {
    this.anahtar ??= deriveKey(
      loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')),
      'unsubscribe',
    );
    return this.anahtar;
  }

  /** Davet postasına konan bağlantı. */
  link(kisiId: string): string {
    return abonelikLinki(
      this.cfg.get<string>('FILL_URL') || 'http://localhost:5174',
      abonelikToken(this.key(), kisiId),
    );
  }

  private async kisi(token: string) {
    const id = abonelikKisi(this.key(), token);
    if (!id) throw gecersiz();
    const { rows } = await sql<{ tenant_id: string; email_ok: boolean }>`
      SELECT tenant_id::text AS tenant_id, email_ok FROM people.persons
       WHERE id = ${id}::bigint AND purged_at IS NULL
    `.execute(this.db);
    if (!rows[0]) throw gecersiz();
    return { id, ...rows[0] };
  }

  async durum(token: string): Promise<{ emailOk: boolean }> {
    return { emailOk: (await this.kisi(token)).email_ok };
  }

  async cik(token: string, ip: string | null): Promise<{ emailOk: false }> {
    const k = await this.kisi(token);
    if (!k.email_ok) return { emailOk: false };
    await this.db.transaction().execute(async (trx) => {
      await sql`
        UPDATE people.persons SET email_ok = false, updated_at = now() WHERE id = ${k.id}::bigint
      `.execute(trx);
      await this.audit.append(trx, {
        tenantId: k.tenant_id,
        actorId: null,
        action: 'person.unsubscribed',
        subjectType: 'person',
        subjectId: k.id,
        meta: { channel: 'email' },
        ip,
      });
    });
    return { emailOk: false };
  }
}
