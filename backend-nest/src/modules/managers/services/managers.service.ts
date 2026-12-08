// Yönetici uçlarının iş kuralları (okuma). Sözleşme: frontend/packages/api/src/managers.ts
//
// Yetki: ekran yalnız SÜPER ADMİNDE (tasarım 7.8), paketlerdeki kuralın aynısı.
//
// SÖZLEŞMEDEN SAPMALAR (portal 014'te kaldırıldı, karar 2026-11-13):
//   - `portalSub` alanı YOK.
//   - `pending` artık "portaldan gelen onay bekleyen kişi" değil, DAVET KUYRUĞU:
//     davet edildi, bağlantıyı henüz kullanmadı. PendingUser'ın portal alanları
//     (portalTitle, portalUnit, firstLoginAt) yerine davetin kendisi veriliyor:
//     e-posta, ne zaman ve kim davet etti, bağlantı ne zaman doluyor.
//
// Anket sayısı ve devir geçmişi ManagerTransferService'ten (19 Kasım; Faz 1'de sıfır/boştu).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { PersonRolesRepository } from '../../person-roles/repositories/person-roles.repository.js';
import { ApiError } from '../../../common/http/api-error.js';
import { PERMISSION_CODES } from '../../../common/security/permissions.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PasswordTokenService } from '../../auth/services/password-token.service.js';
import { ApiKeysRepository } from '../../external-api/api-keys.repository.js';
import { ManagerTransferService } from './manager-transfer.service.js';
import type { CreateManagerDto, ManagerBodyDto } from '../dto/manager-body.dto.js';
import type { ScopePreviewDto } from '../dto/scope-preview.dto.js';
import {
  ManagersRepository,
  type AssignmentRow,
  type GrantRow,
  type ManagerFilter,
  type ManagerRow,
} from '../repositories/managers.repository.js';
import type {
  ActivityRow,
  ManagerDetail,
  ManagerListItem,
  ManagerStatus,
  ParentLimit,
  PendingUser,
  ScopePreview,
} from '../managers.types.js';

const managerErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'MANAGER_NOT_FOUND'),
  /** Kaydi baskasi degistirmis: ekran yeniden yukleyip farki gosterir. */
  version: () => new ApiError(HttpStatus.CONFLICT, 'MANAGER_VERSION'),
  /** Kurumda aktif admin kalmazdi. */
  lastAdmin: () => new ApiError(HttpStatus.CONFLICT, 'MANAGER_LAST_ADMIN'),
  /** Kullanici kendi yetkisini ya da durumunu bu yoldan degistiremez. */
  self: () => new ApiError(HttpStatus.CONFLICT, 'MANAGER_SELF'),
  /** Ust yonetici kendisi ya da kendi altindaki biri olamaz. */
  cycle: () => new ApiError(HttpStatus.CONFLICT, 'MANAGER_PARENT_CYCLE'),
  /** Alt yoneticinin yetkisi ya da kapsami ustunu asiyor. */
  exceedsParent: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'MANAGER_EXCEEDS_PARENT', fields),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
};

@Injectable()
export class ManagersService {
  constructor(
    private readonly repo: ManagersRepository,
    private readonly davet: PasswordTokenService,
    private readonly audit: AuditService,
    private readonly roles: PersonRolesRepository,
    private readonly devir: ManagerTransferService,
    private readonly apiKeys: ApiKeysRepository,
  ) {}

  /** Liste + davet bekleyen sayısı (ekran sekmede rozet gösteriyor). */
  async list(
    user: SessionUser,
    filter: ManagerFilter,
  ): Promise<{ items: ManagerListItem[]; pendingCount: number }> {
    const rows = await this.repo.list(user.tenantId, filter);
    const atamalar = await this.repo.assignments(
      user.tenantId,
      rows.map((r) => r.id),
    );
    const bekleyen = await this.repo.pending(user.tenantId);

    return {
      items: rows.map((r) => this.satir(r, atamalar.filter((a) => a.user_id === r.id))),
      pendingCount: bekleyen.length,
    };
  }

  /** Davet kuyruğu: davet edildi, bağlantıyı henüz kullanmadı. */
  async pending(user: SessionUser): Promise<PendingUser[]> {
    const rows = await this.repo.pending(user.tenantId);

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email ?? '',
      invitedAt: r.invited_at ? r.invited_at.toISOString() : null,
      expiresAt: r.expires_at ? r.expires_at.toISOString() : null,
      invitedBy: r.invited_by,
      // Bağlantının süresi dolmuşsa ekran "daveti yenile" demeli.
      expired: !!r.expires_at && r.expires_at.getTime() < Date.now(),
    }));
  }

  async detail(user: SessionUser, id: string): Promise<ManagerDetail> {
    const row = await this.repo.byId(user.tenantId, id);
    if (!row) throw managerErrors.notFound();

    const atamalar = (await this.repo.assignments(user.tenantId, [id])).filter(
      (a) => a.user_id === id,
    );
    const izinler = await this.repo.grants(id);
    const altindakiler = await this.repo.children(user.tenantId, id);

    const sensitiveUntil: Record<string, string | null> = {};
    for (const g of izinler.filter((x) => x.mode === 'add')) {
      sensitiveUntil[g.code] = g.expires_at ? g.expires_at.toISOString() : null;
    }

    return {
      ...this.satir(row, atamalar),
      extra: this.kodlar(izinler, 'add'),
      removed: this.kodlar(izinler, 'remove'),
      sensitiveUntil,
      scope: {
        // Kapsamsız atama (unit_id NULL) = tüm kurum; birim listesi boş kalır.
        unitIds: [...new Set(atamalar.map((a) => a.unit_id).filter((x): x is string => !!x))],
        types: [...new Set(atamalar.flatMap((a) => a.person_types ?? []))],
      },
      parentLimit: await this.parentLimit(user, row.parent_id),
      children: altindakiler.map((c) => ({
        id: c.id,
        name: c.name,
        status: this.durum(c),
      })),
      surveys: await this.devir.counts(user.tenantId, id),
      transfers: await this.devir.history(user.tenantId, id),
      isSelf: row.id === user.userId,
      totpEnabled: await this.repo.totpEnabled(id),
    };
  }

  /**
   * Üst yöneticinin sınırları: alt yöneticiye bunların DIŞI verilemez.
   * Üst yoksa ya da üst süper adminse sınır yok (null).
   */
  async parentLimit(user: SessionUser, parentId: string | null): Promise<ParentLimit> {
    if (!parentId) return { permissions: null, unitIds: null, types: null };

    const ust = await this.repo.byId(user.tenantId, parentId);
    if (!ust) throw managerErrors.notFound();
    if (ust.is_admin) return { permissions: null, unitIds: null, types: null };

    const atamalar = (await this.repo.assignments(user.tenantId, [parentId])).filter(
      (a) => a.user_id === parentId,
    );
    const izinler = await this.repo.grants(parentId);

    // Üstün etkin izinleri: paketlerinin izinleri + ek izinler − çıkarılanlar.
    // Paket izinleri burada gerekmiyor çünkü paket kimliği zaten sınırın parçası değil;
    // sınır, üstün SAHİP OLDUĞU izin kümesidir.
    const paketIzinleri = await this.paketIzinleri(atamalar);
    const etkin = new Set(paketIzinleri);
    for (const g of izinler) {
      if (g.mode === 'add') etkin.add(g.code);
      else etkin.delete(g.code);
    }

    const birimler = atamalar.map((a) => a.unit_id).filter((x): x is string => !!x);
    const turler = [...new Set(atamalar.flatMap((a) => a.person_types ?? []))];

    // Kapsam ağaç yayılımlıdır: üste "Merkez" verilmişse altına "Üretim" de verilebilir.
    // Bu yüzden sınır, üstün birimlerinin ALTLARIYLA birlikte kümesidir.
    const kapsanan = atamalar.some((a) => !a.unit_id)
      ? null
      : await this.repo.coveredUnits(user.tenantId, [...new Set(birimler)]);

    return {
      permissions: [...etkin].filter((k) => PERMISSION_CODES.includes(k)).sort(),
      // Kapsamsız atama varsa birim sınırı yok.
      unitIds: kapsanan,
      types: turler.length > 0 ? turler : null,
    };
  }

  /**
   * Kapsamın rol boyutu artık sabit üçlü değil, kurumun rol kataloğu. Dizi elemanına
   * yabancı anahtar konamadığı için doğrulama burada: tanınmayan kod yazılırsa kapsam
   * sessizce hiç kimseyi kapsamayan bir kümeye dönerdi.
   */
  private async rolKodlariniDogrula(tenantId: string, kodlar: readonly string[]): Promise<void> {
    if (kodlar.length === 0) return;
    const istenen = [...new Set(kodlar)];
    const bulunan = await this.roles.byCodes(tenantId, istenen);
    if (bulunan.length !== istenen.length) {
      throw managerErrors.validation({ types: 'unknown' });
    }
  }

  // --- Yazma ---

  /**
   * Yeni yonetici. Parola ALINMAZ: e-postasina davet baglantisi gider, parolasini kendisi
   * kurar (karar 2026-11-06). Yetki verme ayri adim: kayit acildiktan sonra detayindan.
   */
  async create(
    user: SessionUser,
    dto: CreateManagerDto,
    ip: string | null,
  ): Promise<{ manager: ManagerDetail; link: string; expiresAt: string }> {
    const ad = squash(dto.name);
    const eposta = squash(dto.email);
    if (!ad) throw managerErrors.validation({ name: 'required' });
    if (!eposta) throw managerErrors.validation({ email: 'required' });

    // Davet akisi auth modulunde duruyor, tekrar yazilmiyor (e-posta cakismasi 409).
    const sonuc = await this.davet.inviteNewUser(user.tenantId, ad, eposta, user.userId, ip);

    return {
      manager: await this.detail(user, sonuc.userId),
      link: sonuc.link,
      expiresAt: sonuc.expiresAt.toISOString(),
    };
  }

  /**
   * Yetki ve kapsam kaydi. Kurallar (tasarim 7.8):
   *   - kayit baskasi tarafindan degistirilmisse 409 (surum damgasi)
   *   - kullanici kendi adminligini kaldiramaz
   *   - kurumda en az bir aktif admin kalmali
   *   - ust yonetici kendisi ya da kendi altindaki biri olamaz (dongu)
   *   - alt yoneticinin izinleri ve kapsami ustunu ASAMAZ
   */
  async update(
    user: SessionUser,
    id: string,
    dto: ManagerBodyDto,
    ip: string | null,
  ): Promise<ManagerDetail> {
    const kendisi = await this.repo.byId(user.tenantId, id);
    if (!kendisi) throw managerErrors.notFound();
    // Surucu xmin'i metin veriyor; karsilastirma sayi uzerinden yapilir.
    if (Number(kendisi.version) !== dto.version) throw managerErrors.version();

    const kendiKaydi = kendisi.id === user.userId;
    if (kendiKaydi && kendisi.is_admin && !dto.isAdmin) throw managerErrors.self();
    if (kendisi.is_admin && !dto.isAdmin && (await this.repo.adminCount(user.tenantId, id)) === 0) {
      throw managerErrors.lastAdmin();
    }

    // Hiyerarsi dongusu: kendisi ya da kendi altindaki biri ust olamaz.
    if (dto.parentId) {
      if (dto.parentId === id) throw managerErrors.cycle();
      const ust = await this.repo.byId(user.tenantId, dto.parentId);
      if (!ust) throw managerErrors.validation({ parentId: 'invalid' });
      if (await this.repo.isDescendant(user.tenantId, id, dto.parentId)) {
        throw managerErrors.cycle();
      }
    }

    const izinler = this.izinleriDogrula(dto);
    // Admin kullanicida paket aranmaz: izni zaten tamdir.
    if (!dto.isAdmin && !dto.packageId) throw managerErrors.validation({ packageId: 'required' });

    await this.rolKodlariniDogrula(user.tenantId, dto.scope.types);

    // Kurum izolasyonu: paket ve birimlerin hepsi bu kurumun olmalı; tek yabancı → hiçbiri yazılmaz.
    if (dto.packageId && !(await this.repo.packageInTenant(user.tenantId, dto.packageId))) {
      throw managerErrors.validation({ packageId: 'invalid' });
    }
    if (!(await this.repo.unitsInTenant(user.tenantId, dto.scope.unitIds))) {
      throw managerErrors.validation({ units: 'invalid' });
    }

    // Ust sinir: alt yonetici ustunun verdiginden fazlasini alamaz.
    const sinir = await this.parentLimit(user, dto.parentId ?? null);
    if (!dto.isAdmin) this.sinirlariDenetle(dto, izinler, sinir);

    await this.repo.transaction(async (trx) => {
      await this.repo.setParentAndAdmin(trx, id, dto.parentId ?? null, dto.isAdmin);
      await this.repo.clearAssignments(trx, id);

      if (dto.packageId) {
        // Kapsam bos ise tek bir "kurum geneli" satiri yazilir (unit_id NULL).
        const birimler: (string | null)[] =
          dto.scope.unitIds.length > 0 ? [...dto.scope.unitIds] : [null];
        for (const birim of birimler) {
          await this.repo.addAssignment(trx, {
            userId: id,
            roleId: dto.packageId,
            unitId: birim,
            types: dto.scope.types,
            grantedBy: user.userId,
          });
        }
      }

      await this.repo.setGrants(trx, id, user.userId, izinler);
      // Admin değilse açtığı API anahtarları kalıcı iptal (yeniden admin olsa da dönmez).
      const iptalAnahtar = dto.isAdmin ? 0 : await this.apiKeys.revokeAllOf(trx, user.tenantId, id);

      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'manager.update',
        subjectType: 'user',
        subjectId: id,
        meta: {
          isAdmin: dto.isAdmin,
          packageId: dto.packageId,
          units: dto.scope.unitIds.length,
          types: dto.scope.types.length,
          extra: dto.extra.length,
          removed: dto.removed.length,
          ...(iptalAnahtar ? { apiKeysRevoked: iptalAnahtar } : {}),
        },
        ip,
      });
    });

    return this.detail(user, id);
  }

  /**
   * Pasife alma. Kurumda admin kalmali ve kullanici kendini pasife alamaz.
   * Anketi olan yonetici devretmeden kapatilamaz: 409 HAS_SURVEYS; transferTo verilirse
   * anketler ayni islemde devredilir (19 Kasim).
   */
  async deactivate(user: SessionUser, id: string, transferTo: string | undefined, ip: string | null): Promise<void> {
    const kendisi = await this.repo.byId(user.tenantId, id);
    if (!kendisi) throw managerErrors.notFound();
    if (kendisi.id === user.userId) throw managerErrors.self();
    if (kendisi.status === 'passive') return;
    if (kendisi.is_admin && (await this.repo.adminCount(user.tenantId, id)) === 0) {
      throw managerErrors.lastAdmin();
    }
    const devralan = await this.devir.pasifOncesi(user, kendisi, transferTo);

    await this.repo.transaction(async (trx) => {
      if (devralan) await this.devir.tasi(trx, user, kendisi, devralan, ip);
      await this.repo.setStatus(trx, id, false);
      // Pasife alınanın API anahtarları kalıcı iptal (geri açılsa da dönmez).
      const iptalAnahtar = await this.apiKeys.revokeAllOf(trx, user.tenantId, id);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'manager.deactivate',
        subjectType: 'user',
        subjectId: id,
        meta: iptalAnahtar ? { apiKeysRevoked: iptalAnahtar } : null,
        ip,
      });
    });
  }

  /** Devralabilecek yöneticiler (anket oluşturma izni olan, aktif). */
  async transferTargets(user: SessionUser, id: string) {
    const kendisi = await this.repo.byId(user.tenantId, id);
    if (!kendisi) throw managerErrors.notFound();
    return this.devir.targets(user, kendisi);
  }

  /** Yönetici detayındaki "Anketlerini devret". */
  async transfer(user: SessionUser, id: string, toId: string, ip: string | null): Promise<{ count: number }> {
    const kendisi = await this.repo.byId(user.tenantId, id);
    if (!kendisi) throw managerErrors.notFound();
    return this.devir.transfer(user, kendisi, toId, ip);
  }

  async reactivate(user: SessionUser, id: string, ip: string | null): Promise<void> {
    const kendisi = await this.repo.byId(user.tenantId, id);
    if (!kendisi) throw managerErrors.notFound();
    if (kendisi.status === 'active') return;

    await this.repo.transaction(async (trx) => {
      await this.repo.setStatus(trx, id, true);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'manager.reactivate',
        subjectType: 'user',
        subjectId: id,
        meta: null,
        ip,
      });
    });
  }

  /**
   * Daveti iptal etme. Portal doneminde "onay bekleyeni reddet" demekti; artik "daveti
   * iptal et": bekleyen baglantilar harcanir ve kayit pasife alinir. Kullanici SILINMEZ,
   * denetim kaydi ona bagli.
   */
  async reject(user: SessionUser, id: string, ip: string | null): Promise<void> {
    const kendisi = await this.repo.byId(user.tenantId, id);
    if (!kendisi) throw managerErrors.notFound();
    // Parolasini kurmus kullanici "davetli" degildir; onu pasife alma ucu kapatir.
    if (kendisi.has_password) throw managerErrors.validation({ status: 'notPending' });

    await this.repo.transaction(async (trx) => {
      await this.repo.cancelInvites(trx, id);
      await this.repo.setStatus(trx, id, false);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'manager.inviteCancel',
        subjectType: 'user',
        subjectId: id,
        meta: null,
        ip,
      });
    });
  }

  /** Seçili kapsamda kaç kişiye gönderilebilir (ekran canlı gösteriyor). */
  async scopePreview(user: SessionUser, dto: ScopePreviewDto): Promise<ScopePreview> {
    await this.rolKodlariniDogrula(user.tenantId, dto.types);
    const { roller, total } = await this.repo.scopeCount(user.tenantId, dto.unitIds, dto.types);

    // Kırılım kurumun rol kataloğundan kuruluyor; eskiden üç değer koda gömülüydü ve
    // kurumun eklediği rol ekranda hiç görünmüyordu. Kimse taşımıyorsa 0 yazar.
    const katalog = await this.roles.list(user.tenantId);
    const byType: Record<string, number> = {};
    for (const r of katalog) {
      if (r.status === 'active') byType[r.code] = 0;
    }
    for (const r of roller) byType[r.type] = r.n;

    return { total, byType };
  }

  /** Kişinin panelde yaptığı işlemler. İçerik yok, yalnız üst veri. */
  async activity(user: SessionUser, id: string): Promise<ActivityRow[]> {
    const row = await this.repo.byId(user.tenantId, id);
    if (!row) throw managerErrors.notFound();

    const rows = await this.repo.activity(user.tenantId, id);
    return rows.map((r) => ({
      at: r.at.toISOString(),
      action: r.action,
      target: r.subject_type ? `${r.subject_type}${r.subject_id ? `#${r.subject_id}` : ''}` : '',
    }));
  }

  // --- Yardımcılar ---

  /** Atamaların işaret ettiği paketlerin izinleri (tek sorgu, tekrarsız). */
  private paketIzinleri(atamalar: AssignmentRow[]): Promise<string[]> {
    return this.repo.permissionsOfRoles([...new Set(atamalar.map((a) => a.role_id))]);
  }

  /** Ek ve cikarilan izinler katalogda olmali; ayni kod iki listede olamaz. */
  private izinleriDogrula(
    dto: ManagerBodyDto,
  ): { code: string; mode: 'add' | 'remove'; expiresAt: Date | null }[] {
    const hepsi = [...dto.extra, ...dto.removed];
    if (hepsi.some((k) => !PERMISSION_CODES.includes(k))) {
      throw managerErrors.validation({ permissions: 'invalid' });
    }
    if (dto.extra.some((k) => dto.removed.includes(k))) {
      throw managerErrors.validation({ permissions: 'conflict' });
    }

    const tarih = (kod: string): Date | null => {
      const deger = dto.sensitiveUntil[kod];
      if (!deger) return null;
      const t = new Date(deger);
      if (Number.isNaN(t.getTime())) throw managerErrors.validation({ sensitiveUntil: 'invalid' });
      return t;
    };

    const ekler = [...new Set(dto.extra)].map((code) => ({
      code,
      mode: 'add' as const,
      expiresAt: tarih(code),
    }));
    const cikanlar = [...new Set(dto.removed)].map((code) => ({
      code,
      mode: 'remove' as const,
      expiresAt: null,
    }));
    return [...ekler, ...cikanlar];
  }

  /** Alt yoneticinin izinleri ve kapsami ustunun sinirlari icinde kalmali. */
  private sinirlariDenetle(
    dto: ManagerBodyDto,
    izinler: { code: string; mode: 'add' | 'remove' }[],
    sinir: ParentLimit,
  ): void {
    // Alan adlari ve degerler sozlesmeye gore: panel bunlari ekrandaki sekmeye ve
    // hata metnine cevirir (mgr.err.scope.units.exceedsParent gibi). Asan birimin
    // kimligi gonderilmez; ekran zaten sinir disi birimleri isaretli gosteriyor.
    if (sinir.permissions) {
      const izinli = new Set(sinir.permissions);
      const asan = izinler.find((g) => g.mode === 'add' && !izinli.has(g.code));
      if (asan) throw managerErrors.exceedsParent({ permissions: 'exceedsParent' });
    }
    if (sinir.unitIds) {
      // Ustu sinirliyken alta "kurum geneli" (bos liste) verilemez.
      if (dto.scope.unitIds.length === 0) throw managerErrors.exceedsParent({ units: 'exceedsParent' });
      const izinli = new Set(sinir.unitIds);
      const asan = dto.scope.unitIds.find((u) => !izinli.has(u));
      if (asan) throw managerErrors.exceedsParent({ units: 'exceedsParent' });
    }
    if (sinir.types) {
      if (dto.scope.types.length === 0) throw managerErrors.exceedsParent({ types: 'exceedsParent' });
      const izinli = new Set(sinir.types);
      const asan = dto.scope.types.find((t) => !izinli.has(t));
      if (asan) throw managerErrors.exceedsParent({ types: 'exceedsParent' });
    }
  }

  private satir(r: ManagerRow, atamalar: AssignmentRow[]): ManagerListItem {
    const ilkAtama = atamalar[0] ?? null;
    const birimler = atamalar.map((a) => a.unit_name).filter((x): x is string => !!x);
    const kurumGeneli = atamalar.some((a) => !a.unit_id);

    return {
      id: r.id,
      name: r.name,
      email: r.email ?? '',
      parentId: r.parent_id,
      parentName: r.parent_name,
      isAdmin: r.is_admin,
      packageId: ilkAtama?.role_id ?? null,
      packageName: ilkAtama?.role_name ?? null,
      scopeSummary: {
        // null = tüm şirket (kapsamsız atama ya da süper admin).
        first: r.is_admin || kurumGeneli ? null : (birimler[0] ?? null),
        more: Math.max(0, new Set(birimler).size - 1),
      },
      status: this.durum(r),
      lastLoginAt: r.last_login_at ? r.last_login_at.toISOString() : null,
      // xmin bigint olarak geliyor (pg surucusu metin veriyor); sozlesme sayi istiyor.
      version: Number(r.version),
    };
  }

  private durum(r: ManagerRow): ManagerStatus {
    if (r.status === 'passive') return 'inactive';
    return r.has_password ? 'active' : 'pending';
  }

  private kodlar(izinler: GrantRow[], mode: 'add' | 'remove'): string[] {
    return izinler.filter((g) => g.mode === mode).map((g) => g.code);
  }

}
