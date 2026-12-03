// Birim ağacının iş kuralları. Uçların sözleşmesi: frontend/packages/api/src/units.ts
//
// Kurallar (tanıtım sürümündeki sahte API ile birebir aynı tutuldu, yoksa ekran
// gerçek API'ye geçince başka davranır):
//   - Aynı üst birim altında aynı adlı iki birim olmaz (Türkçe harf duyarsız karşılaştırma)
//   - Kod kurum genelinde tekil
//   - Birim kendisinin altına taşınamaz (döngü)
//   - Aktif kişisi veya aktif alt birimi olan birim pasife alınamaz
//   - Kök birim pasife alınamaz
//   - Üstü pasif olan birim aktifleştirilemez (önce üst birim açılır)
//   - Birim kalıcı SİLİNMEZ; yalnız pasife alınır (eski raporlar birime bağlı kalır)
//
// Kapsam: yönetici yalnız kendi kapsamındaki ağacı görür. Kapsam dışı birim "bulunamadı"
// sayılır — "var ama göremiyorsun" demek, olmayan bir bilgiyi sızdırmak olurdu.
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import { ApiError } from '../../../common/http/api-error.js';
import { fold, normRef, squash } from '../../../common/text/text.js';
import type { DB } from '../../../db/types.generated.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { scopeCovers, type Scope } from '../../auth/lib/scope.js';
import type { MoveUnitDto, UnitBodyDto, UnitTypeDto } from '../dto/unit.dto.js';
import type {
  UnitDetail,
  UnitNode,
  UnitTree,
  UnitType,
} from '../units.types.js';
import {
  UnitsRepository,
  type UnitRow,
  type UnitTypeRow,
} from '../repositories/units.repository.js';

/** İzin kodu: bu izin olmadan ağaç yalnız okunur. */
const MANAGE = 'units.manage';

// --- Birim uçlarına özel hatalar. Kodlar ekrandaki metinlerle eşleşir. ---

/**
 * Ağacın en fazla kaç kademe derinleşebileceği. Kök 1. kademedir (depth 0).
 * Kurum > bölge > tesis > bina > departman > takım zinciri altıya sığar; daha derin
 * bir ağaç genelde bozuk dosyadan ya da yanlış taşımadan gelir.
 */
export const EN_FAZLA_KADEME = 6;

const unitErrors = {
  /** Yok ya da kapsam dışı. */
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'UNIT_NOT_FOUND'),
  /** Alan bazlı doğrulama (ekran ilgili alanı kırmızıya boyar). */
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
  nameTaken: () => new ApiError(HttpStatus.CONFLICT, 'UNIT_NAME_TAKEN'),
  codeTaken: () => new ApiError(HttpStatus.CONFLICT, 'UNIT_CODE_TAKEN'),
  moveCycle: () => new ApiError(HttpStatus.CONFLICT, 'UNIT_MOVE_CYCLE'),
  /** Kök birim pasife alınamaz. */
  root: () => new ApiError(HttpStatus.CONFLICT, 'UNIT_ROOT'),
  /** Üstü pasif olan birim aktifleştirilemez (ağaçta köksüz kalırdı). */
  parentPassive: () => new ApiError(HttpStatus.CONFLICT, 'UNIT_PARENT_PASSIVE'),
  /** Boş olmayan birim: kaç kişi ve kaç alt birim engelliyor, ekranda gösterilebilsin diye verilir. */
  notEmpty: (people: number, children: number) =>
    new ApiError(HttpStatus.CONFLICT, 'UNIT_NOT_EMPTY', {
      people: String(people),
      children: String(children),
    }),
  typeTaken: () => new ApiError(HttpStatus.CONFLICT, 'UNIT_TYPE_TAKEN'),
  /** Türü kullanan birim var; kaç tane olduğu ekranda gösterilsin diye verilir. */
  typeInUse: (units: number) =>
    new ApiError(HttpStatus.CONFLICT, 'UNIT_TYPE_IN_USE', { units: String(units) }),
  /** Ağaç altı kademeden derin olamaz. */
  tooDeep: () =>
    new ApiError(HttpStatus.CONFLICT, 'UNIT_TOO_DEEP', { max: String(EN_FAZLA_KADEME) }),
  /** İzin var ama kapsam yetmiyor (PermissionGuard ile aynı kod). */
  forbidden: () =>
    new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', { permission: MANAGE }),
};

@Injectable()
export class UnitsService {
  constructor(
    private readonly repo: UnitsRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Ağaç. Kapsamın tepesindeki birimin üstü kapsam dışıdır, o yüzden parentId null
   * verilir: ekran onu kök olarak çizer, görmediği bir birime bağlamaya çalışmaz.
   */
  async tree(user: SessionUser, includeInactive: boolean): Promise<UnitTree> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);

    const [satirlar, turler] = await Promise.all([
      this.repo.listTree(user.tenantId, yetki.scope, includeInactive),
      this.repo.listTypes(user.tenantId),
    ]);

    const gorunen = new Set(satirlar.map((u) => u.id));
    const canManage = yetki.permissions.includes(MANAGE);

    return {
      units: satirlar.map((u) => ({
        ...this.node(u),
        parentId: u.parent_id && gorunen.has(u.parent_id) ? u.parent_id : null,
      })),
      types: turler.map((t) => this.type(t)),
      canManage,
      canManageTypes:
        canManage && (await this.tumKurum(user.tenantId, yetki.scope)),
    };
  }

  /** Birim kartı: ağaç satırı + adres/şehir/iletişim + geçmiş. */
  async detail(user: SessionUser, id: string): Promise<UnitDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const birim = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!birim) throw unitErrors.notFound();

    return this.detailOf(birim);
  }

  /** Yeni birim. Üst birim kapsam içinde olmak zorunda — kapsam dışına ekleme yapılamaz. */
  async create(
    user: SessionUser,
    dto: UnitBodyDto,
    ip: string | null,
  ): Promise<UnitDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);

    const ust = await this.repo.findById(
      user.tenantId,
      dto.parentId,
      yetki.scope,
    );
    if (!ust) throw unitErrors.validation({ parentId: 'required' });

    // Üst birim yalnız "kendisi" olarak kapsamdaysa (alt birimleri hariç atama) altına
    // eklenen birim kapsam DIŞINDA kalırdı: birim oluşur ama yönetici onu göremezdi
    // (eskiden kayıt açılıp 404 dönüyordu). Hiç oluşturmadan reddedilir.
    if (!scopeCovers(yetki.scope, ust.path + '.yeni')) throw unitErrors.forbidden();

    // Üstün kademesi depth+1 (kök 1. kademe); yeni birim bir aşağısı olur.
    if (ust.depth + 2 > EN_FAZLA_KADEME) throw unitErrors.tooDeep();

    const ad = squash(dto.name);
    const kod = normRef(dto.code) || null;

    const yeniId = await this.kodCakismasiniCevir(() =>
      this.repo.transaction(async (trx) => {
        // Kontrol ile yazma arasına başka bir istek girmesin diye üst birim kilitlenir.
        await this.repo.lockUnit(trx, ust.id);
        await this.dogrula(
          user.tenantId,
          { ad, kod, typeId: dto.typeId, parentId: ust.id },
          trx,
        );

        const { id, path } = await this.repo.insertUnit(trx, {
          tenantId: user.tenantId,
          parentId: ust.id,
          parentPath: ust.path,
          typeId: dto.typeId,
          name: ad,
          code: kod,
          address: squash(dto.address) || null,
          city: squash(dto.city) || null,
          contact: squash(dto.contact) || null,
        });

        await this.repo.appendHistory(trx, {
          unitId: id,
          name: ad,
          parentId: ust.id,
          path,
          note: 'Birim oluşturuldu',
          changedBy: user.userId,
        });

        await this.yaz(
          trx,
          user,
          'unit.create',
          id,
          { name: ad, parentId: ust.id },
          ip,
        );
        return id;
      }),
    );

    // Kişi sayıları ve durum tek yerden okunsun diye kayıt yeniden çekilir.
    const olusan = await this.repo.findById(user.tenantId, yeniId, yetki.scope);
    if (!olusan) throw unitErrors.notFound();
    return this.detailOf(olusan);
  }

  /** Ad, tür, kod ve kart alanları. Üst birim bu uçla DEĞİŞMEZ (taşıma ayrı uç). */
  async update(
    user: SessionUser,
    id: string,
    dto: UnitBodyDto,
    ip: string | null,
  ): Promise<UnitDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const birim = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!birim) throw unitErrors.notFound();

    const ad = squash(dto.name);
    const kod = normRef(dto.code) || null;

    const turler = await this.repo.listTypes(user.tenantId);
    const notlar = this.degisiklikNotlari(
      birim,
      { ad, typeId: dto.typeId },
      turler,
    );

    await this.kodCakismasiniCevir(() =>
      this.repo.transaction(async (trx) => {
        // Kök birimin üstü yok; o zaman birimin kendisi kilitlenir.
        await this.repo.lockUnit(trx, birim.parent_id ?? birim.id);
        // Ad çakışması kendi üst biriminin altında aranır, gövdedeki parentId yok sayılır.
        await this.dogrula(
          user.tenantId,
          {
            ad,
            kod,
            typeId: dto.typeId,
            parentId: birim.parent_id,
            exceptId: birim.id,
          },
          trx,
        );

        await this.repo.updateUnit(trx, birim.id, {
          typeId: dto.typeId,
          name: ad,
          code: kod,
          address: squash(dto.address) || null,
          city: squash(dto.city) || null,
          contact: squash(dto.contact) || null,
        });

        // Ad/tür değişmediyse geçmişe satır eklenmez: kart alanı düzeltmesi olay değil.
        for (const not of notlar) {
          await this.repo.appendHistory(trx, {
            unitId: birim.id,
            name: ad,
            parentId: birim.parent_id,
            path: birim.path,
            note: not,
            changedBy: user.userId,
          });
        }

        await this.yaz(trx, user, 'unit.update', birim.id, { name: ad }, ip);
      }),
    );

    const guncel = await this.repo.findById(
      user.tenantId,
      birim.id,
      yetki.scope,
    );
    if (!guncel) throw unitErrors.notFound();
    return this.detailOf(guncel);
  }

  /** Taşıma. Hem birim hem hedef kapsam içinde olmalı; döngü ve ad çakışması engellenir. */
  async move(
    user: SessionUser,
    id: string,
    dto: MoveUnitDto,
    ip: string | null,
  ): Promise<void> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);

    const [birim, hedef] = await Promise.all([
      this.repo.findById(user.tenantId, id, yetki.scope),
      this.repo.findById(user.tenantId, dto.parentId, yetki.scope),
    ]);
    if (!birim || !hedef) throw unitErrors.notFound();

    // Hedef, taşınan birimin kendisi veya altındaysa ağaç kopardı: döngü.
    if (hedef.path === birim.path || hedef.path.startsWith(birim.path + '.')) {
      throw unitErrors.moveCycle();
    }

    // Taşınan ağacın en derin yaprağı da sınırın içinde kalmalı.
    const yukseklik = await this.repo.subtreeHeight(user.tenantId, birim.path);
    if (hedef.depth + 1 + yukseklik > EN_FAZLA_KADEME) throw unitErrors.tooDeep();

    const eskiUstAdi = birim.parent_id
      ? ((await this.repo.findById(user.tenantId, birim.parent_id, yetki.scope))
          ?.name ?? '—')
      : '—';

    await this.repo.transaction(async (trx) => {
      // Hedef kilitlenir: aynı ada sahip iki taşıma/ekleme yan yana geçemesin.
      await this.repo.lockUnit(trx, hedef.id);

      // Yeni üstün altında aynı adlı kardeş var mı?
      const kardesler = await this.repo.siblings(user.tenantId, hedef.id, trx);
      if (
        kardesler.some(
          (k) => k.id !== birim.id && fold(k.name) === fold(birim.name),
        )
      ) {
        throw unitErrors.nameTaken();
      }

      await this.repo.moveSubtree(trx, {
        tenantId: user.tenantId,
        id: birim.id,
        oldPath: birim.path,
        newParentId: hedef.id,
        newParentPath: hedef.path,
      });

      await this.repo.appendHistory(trx, {
        unitId: birim.id,
        name: birim.name,
        parentId: hedef.id,
        path: hedef.path + '.u' + birim.id,
        note: `Taşındı: ${eskiUstAdi} → ${hedef.name}`,
        changedBy: user.userId,
      });

      await this.yaz(
        trx,
        user,
        'unit.move',
        birim.id,
        { from: birim.parent_id, to: hedef.id },
        ip,
      );
    });
  }

  /** Pasife alma. Kök birim ve boş olmayan birim engellenir. */
  async deactivate(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<void> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const birim = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!birim) throw unitErrors.notFound();

    // Kurumun kökü kapanırsa ağaç tepesiz kalır.
    if (!birim.parent_id) throw unitErrors.root();

    const [kisi, cocuk] = await Promise.all([
      this.repo.countPeopleInSubtree(user.tenantId, birim.path),
      this.repo.countActiveChildren(user.tenantId, birim.id),
    ]);
    if (kisi > 0 || cocuk > 0) throw unitErrors.notEmpty(kisi, cocuk);

    await this.repo.transaction(async (trx) => {
      await this.repo.setStatus(trx, birim.id, false);
      await this.repo.appendHistory(trx, {
        unitId: birim.id,
        name: birim.name,
        parentId: birim.parent_id,
        path: birim.path,
        note: 'Pasife alındı',
        changedBy: user.userId,
      });
      await this.yaz(trx, user, 'unit.deactivate', birim.id, null, ip);
    });
  }

  /** Yeniden aktifleştirme. Pasif birimi görmek için ağaç `?inactive=1` ile çekilir. */
  async reactivate(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<void> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const birim = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!birim) throw unitErrors.notFound();

    // Üstü pasifken açılan birim ağaçta köksüz kalır: tree() görünmeyen üstü null
    // yazdığı için ekranda sahte bir kök gibi çizilirdi. Önce üst birim açılmalı.
    if (
      birim.parent_id &&
      !(await this.repo.isActive(user.tenantId, birim.parent_id))
    ) {
      throw unitErrors.parentPassive();
    }

    await this.repo.transaction(async (trx) => {
      await this.repo.setStatus(trx, birim.id, true);
      await this.repo.appendHistory(trx, {
        unitId: birim.id,
        name: birim.name,
        parentId: birim.parent_id,
        path: birim.path,
        note: 'Aktifleştirildi',
        changedBy: user.userId,
      });
      await this.yaz(trx, user, 'unit.reactivate', birim.id, null, ip);
    });
  }

  /**
   * Birim türü ekleme/düzenleme. Tek uç: gövdede id varsa güncellenir, yoksa eklenir.
   * Tür adı kurum içinde tekildir. Şemadaki `code` arayüzde yok, bu yüzden addan üretilir
   * ve bir kez yazılır: kod dış bütünleşmelerin tutunduğu değer, ad değişince kaymaz.
   */
  async saveType(
    user: SessionUser,
    dto: UnitTypeDto,
    ip: string | null,
  ): Promise<UnitType> {
    // GÜVENLİK: türler kurum genelidir. Tek bir şubeyi yöneten kişi tür adını ya da
    // "bayi gibi davranır" işaretini değiştirip bütün kurumu etkileyemesin.
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    if (!(await this.tumKurum(user.tenantId, yetki.scope)))
      throw unitErrors.forbidden();

    const ad = squash(dto.name);
    const turler = await this.repo.listTypes(user.tenantId);

    if (turler.some((t) => t.id !== dto.id && fold(t.name) === fold(ad))) {
      throw unitErrors.typeTaken();
    }
    if (dto.id && !turler.some((t) => t.id === dto.id))
      throw unitErrors.notFound();

    const sonuc = await this.turCakismasiniCevir(() => this.repo.transaction(async (trx) => {
      const satir = dto.id
        ? await this.repo.updateType(trx, user.tenantId, dto.id, {
            name: ad,
            icon: dto.icon,
            isDealer: dto.dealerLike,
          })
        : await this.repo.insertType(trx, {
            tenantId: user.tenantId,
            code: this.turKodu(ad, await this.repo.typeCodes(user.tenantId)),
            name: ad,
            icon: dto.icon,
            isDealer: dto.dealerLike,
          });

      if (!satir) throw unitErrors.notFound();

      await this.yaz(
        trx,
        user,
        'unit_type.save',
        satir.id,
        { name: ad },
        ip,
        'unit_type',
      );
      return satir;
    }));

    return this.type(sonuc);
  }

  /** Birim türü silme: yalnız hiçbir birimde (pasifler dahil) kullanılmayan tür silinir. */
  async deleteType(user: SessionUser, id: string, ip: string | null): Promise<void> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    if (!(await this.tumKurum(user.tenantId, yetki.scope)))
      throw unitErrors.forbidden();
    if (!/^\d+$/.test(id)) throw unitErrors.notFound();

    await this.repo.transaction(async (trx) => {
      const sayi = await this.repo.countUnitsOfType(trx, user.tenantId, id);
      if (sayi === null) throw unitErrors.notFound();
      if (sayi > 0) throw unitErrors.typeInUse(sayi);
      await this.repo.deleteType(trx, user.tenantId, id);
      await this.yaz(trx, user, 'unit_type.delete', id, {}, ip, 'unit_type');
    });
  }

  // --- İç yardımcılar ---

  /** Ad, kod ve tür kontrolleri (ekleme ve düzenleme aynı kuralları kullanır). */
  private async dogrula(
    tenantId: string,
    veri: {
      ad: string;
      kod: string | null;
      typeId: string;
      parentId: string | null;
      exceptId?: string;
    },
    trx: Kysely<DB>,
  ): Promise<void> {
    if (!veri.ad) throw unitErrors.validation({ name: 'required' });

    if (!(await this.repo.typeExists(tenantId, veri.typeId, trx))) {
      throw unitErrors.validation({ typeId: 'required' });
    }

    // Kardeş adları: karşılaştırma Türkçe harf duyarsız, bu yüzden SQL'de değil burada.
    if (veri.parentId) {
      const kardesler = await this.repo.siblings(tenantId, veri.parentId, trx);
      if (
        kardesler.some(
          (k) => k.id !== veri.exceptId && fold(k.name) === fold(veri.ad),
        )
      ) {
        throw unitErrors.nameTaken();
      }
    }

    if (
      veri.kod &&
      (await this.repo.codeTaken(tenantId, veri.kod, veri.exceptId, trx))
    ) {
      throw unitErrors.codeTaken();
    }
  }

  /**
   * Kod tekilliği kurum genelinde olduğu için üst birim kilidiyle korunamaz: iki ayrı
   * dalda aynı kodla eş zamanlı ekleme yapılırsa kontrolü ikisi de geçer, ikinciyi
   * veritabanındaki UNIQUE (tenant_id, code) reddeder. O hatayı 500 yerine 409 yapar.
   */
  private async kodCakismasiniCevir<T>(is: () => Promise<T>): Promise<T> {
    try {
      return await is();
    } catch (err) {
      const pg = err as { code?: string; constraint?: string };
      if (
        pg?.code === '23505' &&
        pg.constraint === 'units_tenant_id_code_key'
      ) {
        throw unitErrors.codeTaken();
      }
      throw err;
    }
  }

  /**
   * İki istek aynı anda aynı türü eklerse kontrolü ikisi de geçer, ikinciyi veritabanındaki
   * UNIQUE kısıtı reddeder. O hatayı 500 yerine 409 yapar.
   */
  private async turCakismasiniCevir<T>(is: () => Promise<T>): Promise<T> {
    try {
      return await is();
    } catch (err) {
      const pg = err as { code?: string; table?: string };
      if (pg?.code === '23505' && pg.table === 'unit_types')
        throw unitErrors.typeTaken();
      throw err;
    }
  }

  /**
   * Kapsam bütün kurumu kapsıyor mu: sınırsız kapsam ya da kurumun her tepe biriminin
   * alt ağacıyla birlikte atanmış olması.
   */
  private async tumKurum(tenantId: string, scope: Scope): Promise<boolean> {
    if (scope.allUnits) return true;
    const kokler = await this.repo.rootPaths(tenantId);
    return (
      kokler.length > 0 && kokler.every((k) => scope.subtreePaths.includes(k))
    );
  }

  /** Düzenlemede geçmişe yazılacak notlar (yalnız gerçekten değişenler). */
  private degisiklikNotlari(
    eski: UnitRow,
    yeni: { ad: string; typeId: string },
    turler: readonly UnitTypeRow[],
  ): string[] {
    const notlar: string[] = [];
    if (eski.name !== yeni.ad) notlar.push(`"${eski.name}" → "${yeni.ad}"`);
    if (eski.type_id !== yeni.typeId) {
      const ad = (id: string) => turler.find((t) => t.id === id)?.name ?? '—';
      notlar.push(`Tür: ${ad(eski.type_id)} → ${ad(yeni.typeId)}`);
    }
    return notlar;
  }

  /**
   * Tür kodu: addan sadeleştirilerek üretilir (Bölge → BOLGE), çakışırsa sonuna sayı
   * eklenir. Şema `UNIQUE (tenant_id, code)` istiyor ve arayüz kod sormuyor.
   */
  private turKodu(ad: string, kullanilan: readonly string[]): string {
    const taban = (
      fold(ad)
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'tur'
    ).slice(0, 40);
    if (!kullanilan.includes(taban)) return taban;

    for (let i = 2; i < 1000; i++) {
      const aday = `${taban}_${i}`;
      if (!kullanilan.includes(aday)) return aday;
    }
    // Buraya düşmek için aynı addan 1000 tür gerekir; sessiz çakışma yerine hata.
    throw unitErrors.typeTaken();
  }

  /** Denetim kaydı. Transaction içinde çağrılır (hash zinciri kilidi oradadır). */
  private async yaz(
    trx: Kysely<DB>,
    user: SessionUser,
    action: AuditAction,
    subjectId: string,
    meta: Record<string, unknown> | null,
    ip: string | null,
    subjectType = 'unit',
  ): Promise<void> {
    await this.audit.append(trx, {
      tenantId: user.tenantId,
      actorId: user.userId,
      action,
      subjectType,
      subjectId,
      meta,
      ip,
    });
  }

  /** Satır → sözleşmedeki UnitNode. Boş alanlar dışarıya '' olarak çıkar. */
  private node(u: UnitRow): UnitNode {
    return {
      id: u.id,
      name: u.name,
      typeId: u.type_id,
      parentId: u.parent_id,
      code: u.code ?? '',
      active: u.status === 'active',
      people: u.direct_people,
      total: u.total_people,
    };
  }

  private async detailOf(u: UnitRow): Promise<UnitDetail> {
    const gecmis = await this.repo.historyOf(u.id);
    return {
      ...this.node(u),
      address: u.address ?? '',
      city: u.city ?? '',
      contact: u.contact ?? '',
      history: gecmis.map((h) => ({
        at: h.at.toISOString(),
        by: h.by ?? '—',
        text: h.note ?? '',
      })),
    };
  }

  private type(t: UnitTypeRow): UnitType {
    return { id: t.id, name: t.name, icon: t.icon, dealerLike: t.is_dealer };
  }
}
