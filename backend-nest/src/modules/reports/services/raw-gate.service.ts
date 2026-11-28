// Ham (maskesiz) içerik kapısı (Faz 4, K6). Telefon açmayla aynı desen
// (modules/people/services/phone-reveal.service.ts):
//   izin → 2FA kurulu → gerekçe (zorunlu) → taze kod (step-up, 5 dk) → denetim kaydı.
// İndirmede (kodla: true, 28 Kasım) girişteki kod sayılmaz: son 5 dk içinde kod penceresinden kod girilmiş olmalı.
// Reddedilen deneme de kaydedilir ("kim denedi"); bu yüzden kontrol guard'da değil burada.
// Gerekçe sunucuda saklanmaz: panel 5 dk içinde aynı gerekçeyi her istekte gönderir, böylece
// her açılış kendi kaydını gerekçesiyle tutar. Ham metin kayda YAZILMAZ.
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { totpZorunluMu } from '../../../common/security/totp-enforce.js';
import { squash } from '../../../common/text/text.js';
import { STEPUP_PENCERE_MS } from '../../auth/guards/stepup.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';

export interface KapiIstegi {
  izin: string;
  /** denetim kodu (report.raw… → hassas kategori) */
  action: AuditAction;
  anketId: string;
  justification: string | undefined;
  ip: string | null;
  /** true: yalnız kod penceresinden girilen kod geçerli (code_stepup_at), girişteki kod sayılmaz */
  kodla?: boolean;
}

@Injectable()
export class RawGateService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /** Kapıdan geçirir; geçemezse hata atar. Dönen değer temizlenmiş gerekçe. */
  async gec(
    user: SessionUser,
    izinVar: boolean,
    x: KapiIstegi,
  ): Promise<string> {
    const gerekce = squash(x.justification ?? '');
    if (!izinVar) {
      await this.yaz(
        user,
        x,
        { result: 'denied', reason: 'no_permission' },
        gerekce,
      );
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', {
        permission: x.izin,
      });
    }
    const totp = totpZorunluMu();
    if (totp && !user.totpConfirmed) {
      await this.yaz(user, x, { result: 'denied', reason: 'no_totp' }, gerekce);
      throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED', {
        permission: x.izin,
      });
    }
    if (!gerekce) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
        justification: 'required',
      });
    }
    // Kod istemek bir ret değil, "şu an sen misin" sorusu: kayda yazılmaz.
    const an = x.kodla ? user.codeStepupAt : user.stepupAt;
    const taze = an != null && Date.now() - an.getTime() < STEPUP_PENCERE_MS;
    if (totp && !taze) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'STEPUP_REQUIRED', {
        windowSeconds: String(STEPUP_PENCERE_MS / 1000),
      });
    }
    return gerekce;
  }

  /** Başarılı açılış kaydı (gerekçe + işleme özgü bilgi; ham metin yok). */
  async kaydet(
    user: SessionUser,
    x: KapiIstegi,
    gerekce: string,
    meta: Record<string, unknown>,
  ): Promise<void> {
    await this.yaz(user, x, meta, gerekce);
  }

  private async yaz(
    user: SessionUser,
    x: KapiIstegi,
    meta: Record<string, unknown>,
    gerekce: string,
  ): Promise<void> {
    await this.db.transaction().execute((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: x.action,
        subjectType: 'survey',
        subjectId: x.anketId,
        meta: { ...meta, ...(gerekce ? { justification: gerekce } : {}) },
        ip: x.ip,
      }),
    );
  }
}
