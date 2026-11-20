// WhatsApp aç/kapa (Faz 5 / 5.9c): kurum ayarı sys.settings 'whatsapp.enabled' (jsonb true/false).
// Okuyan: sihirbaz (features.whatsapp, kanal kuralı); kuyruk aynı anahtarı SQL'de okur (claim).
// Yazan: Ayarlar → WhatsApp (settings/services/whatsapp-settings.service.ts).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

export const WA_AYAR_ANAHTARI = 'whatsapp.enabled';

@Injectable()
export class WhatsappSwitchService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Kayıt yoksa kapalı. */
  async acikMi(tenantId: string): Promise<boolean> {
    const { rows } = await sql<{ acik: boolean }>`
      SELECT value = 'true'::jsonb AS acik FROM sys.settings
       WHERE tenant_id = ${tenantId}::bigint AND key = ${WA_AYAR_ANAHTARI}
    `.execute(this.db);
    return rows[0]?.acik ?? false;
  }
}
