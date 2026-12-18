// Dış API koruyucusu: "Authorization: Bearer ank_…" → özet → geçerli anahtar. Başarılıysa isteğe
// kurum + yetki kapsamları + sentetik süper yönetici oturumu (anahtarı açan kullanıcı adına) iliştirilir.
// Uç, @Scope('…') ile gereken kapsamı bildirir; eksikse 403. Geçersiz/iptal/süresi dolmuş: 401.
import { CanActivate, HttpStatus, Injectable, SetMetadata, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { bindTenant, runAsSystem } from '../../db/tenant-context.js';
import type { Request } from 'express';
import { ApiError } from '../../common/http/api-error.js';
import { RateLimitGuard, type RateLimitAyar } from '../../common/http/rate-limit.guard.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { ApiKeysRepository } from './api-keys.repository.js';
import { EventSourceRepository } from './event-source.repository.js';
import { ozetle } from './api-keys.service.js';

export const KAPSAM = 'api_scope';
export const Scope = (kapsam: string) => SetMetadata(KAPSAM, kapsam);

export type DisIstek = Request & { apiUser: SessionUser; apiKeyId: string };

/** Anahtar bazlı değil IP bazlı: kaba kuvvet denemesini keser; meşru sistem dakikada 600 isteği aşmaz. */
@Injectable()
export class ExternalRateLimitGuard extends RateLimitGuard {
  protected ayar(): RateLimitAyar {
    return { pencereMs: 60 * 1000, enFazla: 600 };
  }
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly repo: ApiKeysRepository,
    private readonly reflector: Reflector,
    private readonly olaylar: EventSourceRepository,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<DisIstek>();
    const m = /^Bearer\s+(ank_[A-Za-z0-9_-]{20,80})$/.exec(req.headers.authorization ?? '');
    const kimlik = m ? await runAsSystem(() => this.repo.bul(ozetle(m[1]))) : null;
    const gereken = this.reflector.get<string | undefined>(KAPSAM, ctx.getHandler());
    if (!kimlik) {
      // Bilinen ama geçersiz anahtarla gelen OLAY isteği panelde "Yetkisiz" görünsün (iptal sonrası
      // şirket sistemi hâlâ gönderiyorsa fark edilsin). Bilinmeyen anahtar kuruma bağlanamaz, yazılmaz.
      if (m && gereken === 'events:write') {
        await runAsSystem(async () => {
          const g = await this.repo.gecersizNeden(ozetle(m[1]));
          if (g) await this.olaylar.logUnauthorized(g.id, g.tenantId, g.neden);
        }).catch(() => undefined);
      }
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED');
    }
    if (gereken && !kimlik.scopes.includes(gereken)) throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    bindTenant(kimlik.tenantId);
    req.apiKeyId = kimlik.id;
    req.apiUser = {
      sessionId: '0', userId: kimlik.createdBy, tenantId: kimlik.tenantId, name: 'API', email: null, isSuperAdmin: true,
      mustChangePassword: false, stepupAt: null, codeStepupAt: null, totpConfirmed: false, totpPending: false,
    };
    return true;
  }
}
