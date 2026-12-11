// Aksiyon kuralları (göç 062): listele, ekle, düzenle, sil. Yalnız süper yönetici.
// Hatalar: 403, 404, 409 (ad çakışması), 422 {survey|name|condition|title|priority|dueDays|routes|default|target}.
// Tetikleme (cevap gelince aksiyon açma) sonraki adımdır; burada yalnız tanım yönetilir.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { superTotpZorunluMu } from '../../../common/security/totp-enforce.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { HEDEF_TURLERI, kosulTemizle, yolHatasi, type Eslesme, type YolSatiri } from '../lib/action-routing.js';
import { ActionRulesRepository, type KuralYazimi } from '../repositories/action-rules.repository.js';

const hata = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND'),
  conflict: () => new ApiError(HttpStatus.CONFLICT, 'CONFLICT'),
  validation: (f: Record<string, string>) => new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};
const ONCELIKLER = ['low', 'medium', 'high'];
const idMi = (x: unknown): x is string => typeof x === 'string' && /^\d{1,18}$/.test(x);

export interface KuralGirdisi {
  surveyId?: unknown; name?: unknown; status?: unknown; condition?: unknown; titleTpl?: unknown;
  descTpl?: unknown; priority?: unknown; dueDays?: unknown; routes?: unknown;
}

@Injectable()
export class ActionRulesService {
  constructor(private readonly repo: ActionRulesRepository, private readonly audit: AuditService) {}

  private ensureSuper(user: SessionUser) {
    if (!user.isSuperAdmin) throw hata.forbidden();
    // 2FA kurmamış süper yönetici bu ayarları değiştiremez (permission.guard ile aynı kural).
    if (!user.totpConfirmed && superTotpZorunluMu()) throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED');
  }

  list(user: SessionUser) {
    this.ensureSuper(user);
    return this.repo.list(user.tenantId);
  }

  /** Ham gövdeyi denetler ve temiz yazım nesnesine çevirir (hata: 422). */
  private async temizle(user: SessionUser, b: KuralGirdisi): Promise<KuralYazimi> {
    const name = squash(typeof b.name === 'string' ? b.name : '');
    if (!name || name.length > 120) throw hata.validation({ name: 'required' });
    if (!idMi(b.surveyId) || !(await this.repo.surveyOk(user.tenantId, b.surveyId))) throw hata.validation({ survey: 'invalid' });
    const condition = kosulTemizle(b.condition);
    if (!condition) throw hata.validation({ condition: 'invalid' });
    const titleTpl = squash(typeof b.titleTpl === 'string' ? b.titleTpl : '');
    if (!titleTpl || titleTpl.length > 200) throw hata.validation({ title: 'required' });
    const descTpl = typeof b.descTpl === 'string' && b.descTpl.trim() ? b.descTpl.trim().slice(0, 4000) : null;
    const priority = typeof b.priority === 'string' ? b.priority : 'medium';
    if (!ONCELIKLER.includes(priority)) throw hata.validation({ priority: 'invalid' });
    const dueDays = b.dueDays === undefined ? 14 : Number(b.dueDays);
    if (!Number.isInteger(dueDays) || dueDays < 1 || dueDays > 365) throw hata.validation({ dueDays: 'invalid' });
    const status = b.status === 'paused' ? 'paused' : 'active';

    const ham = Array.isArray(b.routes) ? (b.routes as Record<string, unknown>[]) : [];
    const routes: YolSatiri[] = ham.map((y, i) => ({
      position: i + 1,
      match: { kind: (y.match as Eslesme | undefined)?.kind ?? 'default', field: (y.match as Eslesme | undefined)?.field, value: (y.match as Eslesme | undefined)?.value, unitId: (y.match as Eslesme | undefined)?.unitId },
      targetKind: y.targetKind as YolSatiri['targetKind'],
      targetUserId: idMi(y.targetUserId) ? y.targetUserId : null,
      targetUnitId: idMi(y.targetUnitId) ? y.targetUnitId : null,
      targetField: typeof y.targetField === 'string' && y.targetField ? y.targetField : null,
    }));
    for (const y of routes) {
      if (!['default', 'field', 'unit'].includes(y.match.kind)) throw hata.validation({ routes: 'invalid' });
      if (!HEDEF_TURLERI.includes(y.targetKind)) throw hata.validation({ target: 'invalid' });
      const eksik = (y.targetKind === 'user' && !y.targetUserId) || (y.targetKind === 'unit_manager' && !y.targetUnitId) || (y.targetKind === 'field_person' && !y.targetField);
      if (eksik) throw hata.validation({ target: 'invalid' });
    }
    const yh = yolHatasi(routes);
    if (yh) throw hata.validation({ [yh]: 'invalid' });
    const kullanicilar = routes.map((y) => y.targetUserId).filter((x): x is string => !!x);
    const birimler = routes.flatMap((y) => [y.targetUnitId, y.match.kind === 'unit' ? (y.match.unitId ?? null) : null]).filter((x): x is string => !!x);
    if (!(await this.repo.usersOk(user.tenantId, kullanicilar)) || !(await this.repo.unitsOk(user.tenantId, birimler)))
      throw hata.validation({ target: 'invalid' });
    return { surveyId: b.surveyId, name, status, condition, titleTpl, descTpl, priority, dueDays, routes };
  }

  async create(user: SessionUser, b: KuralGirdisi, ip: string | null) {
    this.ensureSuper(user);
    const v = await this.temizle(user, b);
    if (await this.repo.nameTaken(user.tenantId, v.name, null)) throw hata.conflict();
    const id = await this.repo.transaction(async (trx) => {
      const yeni = await this.repo.insert(trx, user.tenantId, user.userId, v);
      await this.audit.append(trx, { tenantId: user.tenantId, actorId: user.userId, action: 'action_rule.create', subjectType: 'action_rule', subjectId: yeni, meta: { name: v.name }, ip });
      return yeni;
    });
    return (await this.repo.list(user.tenantId, id))[0];
  }

  async update(user: SessionUser, id: string, b: KuralGirdisi, ip: string | null) {
    this.ensureSuper(user);
    if (!idMi(id) || !(await this.repo.list(user.tenantId, id)).length) throw hata.notFound();
    const v = await this.temizle(user, b);
    if (await this.repo.nameTaken(user.tenantId, v.name, id)) throw hata.conflict();
    await this.repo.transaction(async (trx) => {
      await this.repo.update(trx, user.tenantId, id, v);
      await this.audit.append(trx, { tenantId: user.tenantId, actorId: user.userId, action: 'action_rule.update', subjectType: 'action_rule', subjectId: id, meta: { name: v.name, status: v.status }, ip });
    });
    return (await this.repo.list(user.tenantId, id))[0];
  }

  async remove(user: SessionUser, id: string, ip: string | null) {
    this.ensureSuper(user);
    const k = idMi(id) ? (await this.repo.list(user.tenantId, id))[0] : undefined;
    if (!k) throw hata.notFound();
    await this.repo.transaction(async (trx) => {
      await this.repo.remove(trx, user.tenantId, id);
      await this.audit.append(trx, { tenantId: user.tenantId, actorId: user.userId, action: 'action_rule.delete', subjectType: 'action_rule', subjectId: id, meta: { name: k.name }, ip });
    });
  }
}
