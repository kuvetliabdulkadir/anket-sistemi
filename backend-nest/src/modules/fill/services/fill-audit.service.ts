// Doldurma olaylarını işlem loguna yazar: link açıldı, cevap gönderildi, cihaz devralma
// (kod istendi / devralındı / yanlış kod). Kayıtta kullanıcı yok (katılımcı panelde hesap değil).
//
// Anonimlik: anonim gönderimde kayıt DAVETE değil GÖNDERİME bağlanır ve IP yazılmaz.
// Böylece logdan "kim, ne zaman gönderdi" çıkarılıp cevapla eşleştirilemez.
// İsimli gönderimde kayıt davete bağlanır, IP tutulur.
//
// Log yazılamazsa kişinin işi bozulmaz: hata sunucu günlüğüne düşer.
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DavetSatiri } from '../repositories/fill.repository.js';

type Davet = Pick<
  DavetSatiri,
  'tenant_id' | 'wave_id' | 'invitation_id' | 'privacy_mode'
>;

/** Log satırının hedefi ve IP'si; anonimde davet ve IP yok (saf, testli). */
export function kayitHedefi(d: Davet, ip: string | null) {
  const isimli = d.privacy_mode === 'named';
  return isimli
    ? { subjectType: 'invitation', subjectId: d.invitation_id, ip }
    : { subjectType: 'wave', subjectId: d.wave_id, ip: null };
}

@Injectable()
export class FillAuditService {
  private readonly log = new Logger('Doldurma');

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async yaz(
    d: Davet,
    action: AuditAction,
    ip: string | null,
    meta: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await this.db.transaction().execute((trx) =>
        this.audit.append(trx, {
          tenantId: d.tenant_id,
          actorId: null,
          action,
          ...kayitHedefi(d, ip),
          meta: Object.keys(meta).length ? meta : null,
        }),
      );
    } catch (e) {
      this.log.error(`Denetim kaydı yazılamadı (${action}): ${String(e)}`);
    }
  }
}
