// Kuruma özel olay türleri (göç 059): listeleme, yeniden adlandırma, silme, Excel yüklemesinde açma.
// Yönetim yalnız süper yönetici. Hatalar: 403 FORBIDDEN, 404 NOT_FOUND, 409 CONFLICT (ad çakışması ya da
// tür kullanımda), 422 VALIDATION {label:'required'|'tooLong'} / {types:'limit'}.
// Özel türün işlem türü (categories) yoktur; kodu ('c_…') kural ve olaylarda saklanır, adı değişebilir.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { superTotpZorunluMu } from '../../../common/security/totp-enforce.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  hazirTurKodu,
  OZEL_TUR_SINIRI,
  TUR_ADI_EN_FAZLA,
  turAnahtari,
  yeniTurKodu,
} from '../lib/event-types.js';
import { OLAYLAR, type OlayTuru } from '../lib/rule-rules.js';
import { EventTypesRepository } from '../repositories/event-types.repository.js';

const typeErrors = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND'),
  conflict: () => new ApiError(HttpStatus.CONFLICT, 'CONFLICT'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

@Injectable()
export class EventTypesService {
  constructor(
    private readonly repo: EventTypesRepository,
    private readonly audit: AuditService,
  ) {}

  private ensureSuper(user: SessionUser) {
    if (!user.isSuperAdmin) throw typeErrors.forbidden();
    // 2FA kurmamış süper yönetici bu ayarları değiştiremez (permission.guard ile aynı kural).
    if (!user.totpConfirmed && superTotpZorunluMu()) throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED');
  }

  /** Kurumun özel tür kodları (kural doğrulaması için). */
  async codes(tenantId: string): Promise<string[]> {
    return (await this.repo.list(tenantId)).map((t) => t.code);
  }

  /** Özel türlerin eşleştirme anahtarı → kod. */
  async anahtarlar(tenantId: string): Promise<Map<string, string>> {
    return new Map(
      (await this.repo.list(tenantId)).map((t) => [t.name_key, t.code]),
    );
  }

  /** Kod → ad (hazır + özel); kural ve olay listelerinde etiket çözmek için. */
  async labels(tenantId: string): Promise<Map<string, string>> {
    const m = new Map<string, string>(OLAYLAR.map((o) => [o.type, o.label]));
    for (const t of await this.repo.list(tenantId)) m.set(t.code, t.label);
    return m;
  }

  /** meta.events: hazır katalog + kurumun özel türleri. */
  async catalog(tenantId: string): Promise<OlayTuru[]> {
    const ozel = (await this.repo.list(tenantId)).map((t) => ({
      type: t.code,
      label: t.label,
      categories: [],
      custom: true,
    }));
    // Sözleşme her türde custom alanını bekler: hazır türlerde false
    return [...OLAYLAR.map((o) => ({ ...o, custom: false })), ...ozel];
  }

  async setArchive(user: SessionUser, code: string, archived: boolean) {
    this.ensureSuper(user);
    if (!await this.repo.setArchive(user.tenantId, user.userId, code, archived))
      throw new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND');
  }

  async overview(user: SessionUser) {
    this.ensureSuper(user);
    const [labels, rows] = await Promise.all([
      this.labels(user.tenantId), this.repo.overview(user.tenantId, user.userId),
    ]);
    return rows.map(row => ({ ...row, label: labels.get(row.code) ?? row.code }));
  }

  async list(user: SessionUser) {
    this.ensureSuper(user);
    const [turler, kullanim] = await Promise.all([
      this.repo.list(user.tenantId),
      this.repo.usage(user.tenantId),
    ]);
    return turler.map((t) => ({
      id: t.id,
      code: t.code,
      label: t.label,
      ruleCount: kullanim.get(t.code)?.rules ?? 0,
      eventCount: kullanim.get(t.code)?.events ?? 0,
      createdAt: t.created_at.toISOString(),
    }));
  }

  /** Ad doğrulaması: boşlukları sadeleştirir; boş ya da 60 karakterden uzunsa 422. */
  private temizAd(ham: unknown): string {
    const ad = squash(typeof ham === 'string' ? ham : '');
    if (!ad) throw typeErrors.validation({ label: 'required' });
    if (ad.length > TUR_ADI_EN_FAZLA)
      throw typeErrors.validation({ label: 'tooLong' });
    return ad;
  }

  async rename(
    user: SessionUser,
    id: string,
    label: string,
    ip: string | null,
  ) {
    this.ensureSuper(user);
    if (!/^\d{1,18}$/.test(id)) throw typeErrors.notFound();
    const t = await this.repo.one(user.tenantId, id);
    if (!t) throw typeErrors.notFound();
    const ad = this.temizAd(label);
    const key = turAnahtari(ad);
    // Hazır tür adıyla ya da başka özel türle çakışma
    if (hazirTurKodu(ad) || (await this.repo.keyTaken(user.tenantId, key, id)))
      throw typeErrors.conflict();
    await this.repo.transaction(async (trx) => {
      await this.repo.rename(trx, user.tenantId, id, ad, key);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'event_type.update',
        subjectType: 'event_type',
        subjectId: id,
        meta: { code: t.code, from: t.label, to: ad },
        ip,
      });
    });
    return { id, code: t.code, label: ad };
  }

  async remove(user: SessionUser, id: string, ip: string | null) {
    this.ensureSuper(user);
    if (!/^\d{1,18}$/.test(id)) throw typeErrors.notFound();
    const t = await this.repo.one(user.tenantId, id);
    if (!t) throw typeErrors.notFound();
    const k = (await this.repo.usage(user.tenantId)).get(t.code);
    if (k && (k.rules > 0 || k.events > 0)) throw typeErrors.conflict();
    await this.repo.transaction(async (trx) => {
      await this.repo.remove(trx, user.tenantId, id);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'event_type.delete',
        subjectType: 'event_type',
        subjectId: id,
        meta: { code: t.code, label: t.label },
        ip,
      });
    });
  }

  /** Mevcut + yeni türlerin toplamı sınırı aşıyor mu (aşarsa 422 {types:'limit'}). */
  async sinirKontrol(tenantId: string, yeniSayisi: number): Promise<void> {
    const mevcut = (await this.repo.list(tenantId)).length;
    if (mevcut + yeniSayisi > OZEL_TUR_SINIRI)
      throw typeErrors.validation({ types: 'limit' });
  }

  /**
   * Excel yüklemesinde bulunmayan türleri açar. `yeniler`: anahtar → ilk yazılan ad (zaten tekil).
   * Dönüş: anahtar → kod. Aynı anda başka istek aynı adı açtıysa o satırın kodu okunup kullanılır.
   */
  async olustur(
    user: SessionUser,
    yeniler: ReadonlyMap<string, string>,
    ip: string | null,
  ): Promise<Map<string, string>> {
    const sonuc = new Map<string, string>();
    if (!yeniler.size) return sonuc;
    await this.repo.transaction(async (trx) => {
      const mevcut = await this.repo.list(user.tenantId, trx);
      for (const t of mevcut) sonuc.set(t.name_key, t.code);
      const eklenecek = [...yeniler].filter(([k]) => !sonuc.has(k));
      if (mevcut.length + eklenecek.length > OZEL_TUR_SINIRI)
        throw typeErrors.validation({ types: 'limit' });
      for (const [key, label] of eklenecek) {
        const t = await this.repo.insert(trx, {
          tenantId: user.tenantId,
          code: yeniTurKodu(),
          label,
          key,
          userId: user.userId,
        });
        if (!t) continue; // yarış: aşağıda yeniden okunur
        sonuc.set(key, t.code);
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'event_type.create',
          subjectType: 'event_type',
          subjectId: t.id,
          meta: { code: t.code, label },
          ip,
        });
      }
      // Yarışta kaçan varsa kodunu oku
      if (eklenecek.some(([k]) => !sonuc.has(k)))
        for (const t of await this.repo.list(user.tenantId, trx))
          sonuc.set(t.name_key, t.code);
    });
    return sonuc;
  }
}
