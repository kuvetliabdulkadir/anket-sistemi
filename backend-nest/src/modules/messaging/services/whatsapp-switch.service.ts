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

  /**
   * Gönderimde kullanılabilir mi: açık VE (Meta hesabı kayıtlı YA DA üretim dışı → sahte sürücü).
   * Sihirbaz bunu kullanır; kuyruk aynı kuralı claim + işleyicide uygular.
   */
  async kullanilabilir(tenantId: string): Promise<boolean> {
    if (!(await this.acikMi(tenantId))) return false;
    if (process.env.NODE_ENV !== 'production') return true;
    const { rows } = await sql<{ var: boolean }>`
      SELECT EXISTS (SELECT 1 FROM dist.channel_accounts
                      WHERE tenant_id = ${tenantId}::bigint AND channel = 'whatsapp' AND provider = 'meta'
                        AND is_default AND status = 'active') AS var
    `.execute(this.db);
    return rows[0]?.var ?? false;
  }
}
