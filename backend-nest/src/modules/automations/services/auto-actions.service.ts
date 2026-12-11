// Ayarlar → Otomatik aksiyon (göç 067): kurum başına tek anahtar + eşik + en az cevap. Yalnız süper yönetici.
// 422 {threshold|minN}. Değer sys.settings 'actions.auto' anahtarında durur.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { superTotpZorunluMu } from '../../../common/security/totp-enforce.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { ActionRulesRepository, otomatikTemizle, type OtomatikAyar } from '../repositories/action-rules.repository.js';

@Injectable()
export class AutoActionsService {
  constructor(private readonly repo: ActionRulesRepository, private readonly audit: AuditService) {}

  private ensureSuper(user: SessionUser) {
    if (!user.isSuperAdmin) throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    // 2FA kurmamış süper yönetici bu ayarları değiştiremez (permission.guard ile aynı kural).
    if (!user.totpConfirmed && superTotpZorunluMu()) throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED');
  }

  get(user: SessionUser) {
    this.ensureSuper(user);
    return this.repo.otomatikAyar(user.tenantId);
  }

  async save(user: SessionUser, b: Partial<OtomatikAyar>, ip: string | null) {
    this.ensureSuper(user);
    const f: Record<string, string> = {};
    const t = Number(b.threshold);
    const n = Number(b.minN);
    if (!Number.isFinite(t) || t < 0 || t > 10) f.threshold = 'invalid';
    if (!Number.isInteger(n) || n < 5 || n > 10000) f.minN = 'invalid';
    if (Object.keys(f).length) throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f);
    const v = otomatikTemizle({ enabled: b.enabled === true, threshold: t, minN: n });
    await this.repo.transaction(async (trx) => {
      await this.repo.otomatikKaydet(trx, user.tenantId, v);
      await this.audit.append(trx, { tenantId: user.tenantId, actorId: user.userId, action: 'auto_action.update', subjectType: 'setting', subjectId: 'actions.auto', meta: { ...v }, ip });
    });
    return v;
  }
}
