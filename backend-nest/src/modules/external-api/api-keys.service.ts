// Ayarlar → API anahtarları: ekle (anahtar yalnız bir kez döner), listele, iptal et. Yalnız süper yönetici.
// Hatalar: 403, 404, 422 {name|scopes|expiresAt}.
import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/http/api-error.js';
import { squash } from '../../common/text/text.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { ApiKeysRepository } from './api-keys.repository.js';

export const API_KAPSAMLARI = ['events:write', 'actions:read', 'actions:write', 'units:write'] as const;
export const ozetle = (anahtar: string) => createHash('sha256').update(anahtar).digest('hex');

const hata = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND'),
  validation: (f: Record<string, string>) => new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

export interface AnahtarGirdisi { name?: unknown; scopes?: unknown; expiresAt?: unknown }

@Injectable()
export class ApiKeysService {
  constructor(private readonly repo: ApiKeysRepository, private readonly audit: AuditService) {}

  list(user: SessionUser) {
    if (!user.isSuperAdmin) throw hata.forbidden();
    return this.repo.list(user.tenantId);
  }

  async create(user: SessionUser, b: AnahtarGirdisi, ip: string | null) {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const name = squash(typeof b.name === 'string' ? b.name : '');
    if (!name || name.length > 80) throw hata.validation({ name: 'required' });
    const scopes = Array.isArray(b.scopes) ? [...new Set(b.scopes.map(String))] : [];
    if (!scopes.length || scopes.some((s) => !(API_KAPSAMLARI as readonly string[]).includes(s))) throw hata.validation({ scopes: 'invalid' });
    let expiresAt: Date | null = null;
    if (typeof b.expiresAt === 'string' && b.expiresAt) {
      expiresAt = new Date(b.expiresAt);
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) throw hata.validation({ expiresAt: 'invalid' });
    }
    const anahtar = `ank_${randomBytes(32).toString('base64url')}`;
    const id = await this.repo.transaction(async (trx) => {
      const yeni = await this.repo.insert(trx, { tenantId: user.tenantId, userId: user.userId, name, prefix: anahtar.slice(0, 8), hash: ozetle(anahtar), scopes, expiresAt });
      await this.audit.append(trx, { tenantId: user.tenantId, actorId: user.userId, action: 'api_key.create', subjectType: 'api_key', subjectId: yeni, meta: { name, scopes }, ip });
      return yeni;
    });
    return { id, key: anahtar, name, prefix: anahtar.slice(0, 8), scopes };
  }

  async revoke(user: SessionUser, id: string, ip: string | null) {
    if (!user.isSuperAdmin) throw hata.forbidden();
    if (!/^\d{1,18}$/.test(id)) throw hata.notFound();
    await this.repo.transaction(async (trx) => {
      if (!(await this.repo.revoke(trx, user.tenantId, id))) throw hata.notFound();
      await this.audit.append(trx, { tenantId: user.tenantId, actorId: user.userId, action: 'api_key.revoke', subjectType: 'api_key', subjectId: id, meta: {}, ip });
    });
  }
}
