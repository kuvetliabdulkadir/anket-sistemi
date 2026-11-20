// Ayarlar → WhatsApp (Faz 5 / 5.9c). Sözleşme: frontend/packages/api/src/settings.ts
// (GET/PUT /settings/whatsapp {enabled}). Yalnız süper admin (denetleyicide).
// Hesap bilgileri (Meta) 5.10'da kanal hesabına; burada yalnız aç/kapa.
import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  WA_AYAR_ANAHTARI,
  WhatsappSwitchService,
} from '../../messaging/services/whatsapp-switch.service.js';
import { SettingsRepository } from '../repositories/settings.repository.js';

@Injectable()
export class WhatsappSettingsService {
  constructor(
    private readonly anahtar: WhatsappSwitchService,
    private readonly repo: SettingsRepository,
    private readonly audit: AuditService,
  ) {}

  async get(user: SessionUser): Promise<{ enabled: boolean }> {
    return { enabled: await this.anahtar.acikMi(user.tenantId) };
  }

  /** Değişmediyse yazmaz, denetime de düşmez. */
  async save(
    user: SessionUser,
    enabled: boolean,
    ip: string | null,
  ): Promise<{ enabled: boolean }> {
    const once = await this.anahtar.acikMi(user.tenantId);
    if (once === enabled) return { enabled };
    await this.repo.transaction(async (trx) => {
      await this.repo.set(trx, user.tenantId, { [WA_AYAR_ANAHTARI]: enabled });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.whatsapp',
        subjectType: 'setting',
        subjectId: 'whatsapp',
        meta: { diff: [{ field: 'enabled', before: once, after: enabled }] },
        ip,
      });
    });
    return { enabled };
  }
}
