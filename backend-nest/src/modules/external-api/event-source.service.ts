// Olay kaynağı: şirket sisteminin POST /api/external/events ile gönderdiği işlem bildirimleri.
//   - İmza anahtarı (isteğe bağlı): kayıtlıysa her istek X-Signature: sha256=<hex HMAC(anahtar, ham gövde)>
//     taşımalı; tutmayan istek 401 alır ve günlüğe "imza hatalı" diye düşer. Anahtar yalnız üretildiğinde
//     bir kez gösterilir, şifreli saklanır.
//   - Gelen her istek dist.event_intake_log'a sayılarıyla yazılır (satır içeriği değil): ekrandaki
//     "son alınan olaylar ve hata sayıları" buradan gelir. 90 günden eskisi zamanlayıcıyla silinir.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/http/api-error.js';
import { decrypt, encrypt, loadKey } from '../../common/security/crypto.js';
import { deriveKey } from '../../common/security/keys.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { SchedulerService } from '../scheduler/services/scheduler.service.js';
import {
  EventSourceRepository,
  type IstekDurumu,
} from './event-source.repository.js';

const hata = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  badSignature: () => new ApiError(HttpStatus.UNAUTHORIZED, 'BAD_SIGNATURE'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

@Injectable()
export class EventSourceService {
  private anahtar?: Buffer;

  constructor(
    private readonly repo: EventSourceRepository,
    private readonly audit: AuditService,
    private readonly cfg: ConfigService,
    scheduler: SchedulerService,
  ) {
    scheduler.adimEkle(() => this.repo.purge());
  }

  /** Seçili dönemde hatalı ya da satır atlanan istekler (en çok 500). */
  async requests(user: SessionUser, tur: string, saat: number) {
    if (!user.isSuperAdmin) throw hata.forbidden();
    if (tur !== 'failed' && tur !== 'skipped')
      throw hata.validation({ type: 'invalid' });
    const s = saat === 168 ? 168 : 24;
    return this.repo.recent(user.tenantId, 500, { tur, saat: s });
  }

  async view(user: SessionUser) {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const t = user.tenantId;
    const [imza, keys, son, gun, hafta, recent] = await Promise.all([
      this.repo.signature(t),
      this.repo.eventKeys(t),
      this.repo.lastAccepted(t),
      this.repo.stats(t, 24),
      this.repo.stats(t, 24 * 7),
      this.repo.recent(t, 20),
    ]);
    return {
      signatureSet: !!imza,
      signatureLast4: imza?.last4 ?? null,
      keys,
      lastEventAt: son,
      stats24h: gun,
      stats7d: hafta,
      recent,
    };
  }

  /** Yeni imza anahtarı üretir; düz hâli YALNIZ bu yanıtta döner. Eskisi hemen geçersiz olur. */
  async createSignature(
    user: SessionUser,
    ip: string | null,
  ): Promise<{ secret: string }> {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const secret = 'whsec_' + randomBytes(24).toString('base64url');
    await this.repo.setSignature(user.tenantId, user.userId, {
      enc: encrypt(secret, this.key()),
      last4: secret.slice(-4),
    });
    await this.denetim(user, 'create', ip);
    return { secret };
  }

  async deleteSignature(user: SessionUser, ip: string | null): Promise<void> {
    if (!user.isSuperAdmin) throw hata.forbidden();
    await this.repo.setSignature(user.tenantId, user.userId, null);
    await this.denetim(user, 'delete', ip);
  }

  /** İmza kayıtlıysa doğrular; tutmazsa günlüğe yazar ve 401 fırlatır. */
  async verify(
    tenantId: string,
    apiKeyId: string,
    ham: Buffer | undefined,
    baslik: string | undefined,
  ): Promise<void> {
    const imza = await this.repo.signature(tenantId);
    if (!imza) return;
    const beklenen = createHmac('sha256', decrypt(imza.enc, this.key()))
      .update(ham ?? Buffer.alloc(0))
      .digest();
    const gelen = Buffer.from(
      (baslik ?? '').trim().replace(/^sha256=/, ''),
      'hex',
    );
    if (gelen.length === beklenen.length && timingSafeEqual(gelen, beklenen))
      return;
    await this.repo.log({
      tenantId,
      apiKeyId,
      eventType: null,
      rows: 0,
      accepted: 0,
      skipped: 0,
      status: 'bad_signature',
      error: baslik ? 'İmza tutmuyor' : 'X-Signature başlığı yok',
    });
    throw hata.badSignature();
  }

  /** Olay ucunun sonucunu (ya da hatasını) günlüğe yazar. */
  async record(
    tenantId: string,
    apiKeyId: string,
    eventType: string | undefined,
    satir: number,
    sonuc: {
      accepted?: number;
      skipped?: { row: number; reason: string }[];
      needsConfirm?: boolean;
    } | null,
    hataKodu: string | null,
  ): Promise<void> {
    const kabul = sonuc?.accepted ?? 0;
    const atlanan = Array.isArray(sonuc?.skipped) ? sonuc.skipped.length : 0;
    const durum: IstekDurumu = hataKodu
      ? 'rejected'
      : sonuc?.needsConfirm
        ? 'needs_confirm'
        : atlanan > 0
          ? kabul > 0
            ? 'partial'
            : 'skipped' // hepsi atlandı: hata değil (ör. aynı gün tekrar)
          : 'ok';
    await this.repo.log({
      tenantId,
      apiKeyId,
      eventType: eventType ?? null,
      rows: satir,
      accepted: kabul,
      skipped: atlanan,
      skipDetails: sonuc?.skipped?.map(({ row, reason }) => ({ row, reason })),
      status: durum,
      error:
        hataKodu ??
        (sonuc?.needsConfirm
          ? 'Yeni olay türü onay bekliyor (confirmNewTypes)'
          : null),
    });
  }

  private async denetim(
    user: SessionUser,
    islem: 'create' | 'delete',
    ip: string | null,
  ) {
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.eventSignature',
        subjectType: 'setting',
        subjectId: 'event_signature',
        meta: { action: islem },
        ip,
      }),
    );
  }

  private key(): Buffer {
    this.anahtar ??= deriveKey(
      loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')),
      'integration-secret',
    );
    return this.anahtar;
  }
}
