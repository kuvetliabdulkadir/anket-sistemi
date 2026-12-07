// Mesaj yer tutucularının listesi (Ayarlar → Mesaj şablonları, gönderim ve kural ekranları).
// Yetki şablon ekranıyla aynı: messageTemplates.manage. Örnek değerler sabittir, gerçek kişi verisi değil.
import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import {
  ornekAlanDegeri,
  ornekDegerler,
  TEMEL_TUTUCULAR,
} from '../../messaging/lib/placeholders.js';
import { MessageFieldsRepository } from '../../messaging/repositories/message-fields.repository.js';

@Controller('settings/placeholders')
@UseGuards(SessionGuard, PermissionGuard)
@RequirePermission('messageTemplates.manage')
@ApiTags('Ayarlar')
export class PlaceholdersController {
  constructor(private readonly alanlar: MessageFieldsRepository) {}

  /** Temel değişkenler + kurumun mesaja açık olay alanları, örnek değerleriyle. */
  @Get()
  async list(@CurrentUser() user: SessionUser) {
    const [kurum, acik] = await Promise.all([
      this.alanlar.kurumAdi(user.tenantId),
      this.alanlar.acik(user.tenantId),
    ]);
    const ornek = ornekDegerler(kurum);
    return {
      base: TEMEL_TUTUCULAR.map((key) => ({ key, sample: ornek[key]! })),
      eventFields: acik.map((a) => ({
        code: a.code,
        label: a.label,
        sample: ornekAlanDegeri(a.kind),
      })),
    };
  }
}
