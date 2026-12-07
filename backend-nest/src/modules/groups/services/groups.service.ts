// Grup uçlarının iş kuralları. Sözleşme: frontend/packages/api/src/groups.ts
//
// Okuma kuralları:
//   - Grup kaydının KENDİSİ kapsamla süzülmez; kapsamı daraltan şey üye listesidir.
//     Yöneticinin göremediği üyeler listelenmez, yalnız sayıları verilir.
//   - Dinamik grupta üye listesi tutulmaz: kural her okumada yeniden çalıştırılır.
//
// Yazma kuralları:
//   - Grubun türü (statik/dinamik) kayıt açıldıktan sonra DEĞİŞMEZ. Statik bir grubu
//     dinamiğe çevirmek elle seçilmiş üyeleri sessizce silmek olurdu.
//   - Statik grupta düzenleme, yöneticinin GÖRDÜĞÜ üyeleri değiştirir; kapsam dışı
//     üyeler olduğu gibi korunur. Yoksa dar kapsamlı bir yönetici grubu kaydettiğinde
//     görmediği üyeleri farkında olmadan atardı.
//   - Üye olarak yalnız kapsam içindeki AKTİF kişiler kabul edilir; diğerleri atlanır.
//   - Grubun KENDİSİNİ (ad, kural, aktif/pasif) yalnız tüm etkin üyelerini gören değiştirir.
//     Grup kurumun ortak kaydı: dar kapsamlı yönetici başkalarının kullandığı grubu
//     yeniden adlandırıp kapatamasın. Kendi kapsamındaki üyeleri ekleyip çıkarmak serbest.
//   - Ad çakışması Türkçe harf duyarsız ve pasif gruplar dahil kontrol edilir
//     (tablodaki UNIQUE (tenant_id, name) kısıtı da bunu bekliyor).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { isEmptyScope, type Scope } from '../../auth/lib/scope.js';
import { UnitsRepository } from '../../units/repositories/units.repository.js';
import { PeopleRepository } from '../../people/repositories/people.repository.js';
import { PersonRolesRepository } from '../../person-roles/repositories/person-roles.repository.js';
import type { GroupBodyDto } from '../dto/group-body.dto.js';
import type { MembersDto } from '../dto/members.dto.js';
import type { PreviewDto } from '../dto/preview.dto.js';
import { rulesOf } from '../lib/group-rules.js';
import { sinirliParalel } from '../lib/limited-map.js';
import {
  GroupsRepository,
  type GroupRow,
  type MemberCount,
  type MemberRow,
} from '../repositories/groups.repository.js';
import type {
  GroupDetail,
  GroupMember,
  GroupPreview,
  GroupRule,
  GroupSummary,
} from '../groups.types.js';

/** "Grupları yönet" izni; YAZMA uçlarının hepsinde guard ile istenir. */
const MANAGE = 'groups.manage';

/**
 * OKUMA izni: bu ikisinden BİRİ yeterli. Guard'a yazılamaz, çünkü @RequirePermission
 * verilen izinlerin HEPSİNİ ister; "biri yeterli" kuralının yeri bu yüzden servis.
 *
 * Neden izin şart: grup detayı ve kural önizlemesi kapsamdaki kişilerin ad-soyadını,
 * türünü ve birimini döndürüyor. İzinsiz bırakılırsa Kişiler modülünün izin duvarı
 * Gruplar üzerinden dolanılır. Gönderim sihirbazı yazılınca listeye 'dispatch.send' eklenir.
 */
const READ_ANY = ['groups.manage', 'people.manage'];

/**
 * Dinamik grup detayında dönen en fazla üye satırı. Kural "kök birim ve altındakiler"
 * olduğunda kurumun tüm kişi listesi tek yanıta sığmasın diye var; gerçek büyüklük
 * `members` sayacında yazıyor.
 *
 * STATİK grupta sınır YOK ve olmamalı: çekmece `memberRows`'u geri `memberIds` olarak
 * gönderiyor, yani kesilmiş bir liste kaydedildiğinde görünmeyen üyeler gruptan silinirdi.
 */
const MAX_ROWS = 500;

/** Kural önizlemesinde gösterilen örnek kişi sayısı (ekran ilk 20'yi listeliyor). */
const SAMPLE = 20;

/** Listede aynı anda çalışan dinamik grup sayımı (havuzun geri kalanı öteki isteklere kalır). */
const DINAMIK_SAYIM_PARALEL = 3;

/** Kuralda kabul edilen kaynak değerleri; DTO yalnız "metin" diyebildiği için burada
 *  denetlenir. Tür değerleri artık sabit liste DEĞİL: kurumun rol kataloğundan gelir. */
const SOURCES = ['manual', 'excel', 'integration'];

const groupErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'GROUP_NOT_FOUND'),
  /** Alan bazlı doğrulama (ekran ilgili alanı kırmızıya boyar). */
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
  /** Aynı adlı grup var. */
  nameTaken: () => new ApiError(HttpStatus.CONFLICT, 'GROUP_NAME_TAKEN'),
  /** Dinamik grupta üye listesi elle değiştirilemez. */
  notStatic: () => new ApiError(HttpStatus.CONFLICT, 'GROUP_NOT_STATIC'),
  /**
   * Pasif gruba üye eklenemez (Yapılacaklar 3.3). Çıkarma serbest: temizlik
   * yapmak zararsız, pasif gruba yeni üye yazmak ise sessiz bir yanlış olurdu.
   */
  passive: () => new ApiError(HttpStatus.CONFLICT, 'GROUP_PASSIVE'),
  /** Kaydı bu arada başkası değiştirmiş: ekran yeniden yükleyip farkı gösterir. */
  version: () => new ApiError(HttpStatus.CONFLICT, 'GROUP_VERSION'),
  /** Grubun kapsam dışı üyeleri var: grubun kendisi değiştirilemez. */
  outOfScope: () => new ApiError(HttpStatus.FORBIDDEN, 'GROUP_OUT_OF_SCOPE'),
  /** Okuma izni yok; guard'ın yazma uçlarında verdiği hatanın aynısı. */
  forbidden: () =>
    new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', { permission: MANAGE }),
};

@Injectable()
export class GroupsService {
  constructor(
    private readonly repo: GroupsRepository,
    private readonly people: PeopleRepository,
    private readonly units: UnitsRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
    private readonly roles: PersonRolesRepository,
  ) {}

  // ----------------------------------------------------------------- okuma

  /** Liste. Üye sayıları statikte tek sorguda, dinamikte grup başına hesaplanır. */
  async list(user: SessionUser): Promise<GroupSummary[]> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    this.okumaIzni(yetki.permissions);
    const satirlar = await this.repo.list(user.tenantId);

    const statikler = satirlar.filter((g) => !g.is_dynamic).map((g) => g.id);
    const statikSayilar = await this.repo.staticCounts(
      user.tenantId,
      statikler,
      yetki.scope,
    );

    // Dinamik grupların kuralları farklı olduğu için tek sorguda toplanamaz; sorgular
    // paralel gider ama en çok DINAMIK_SAYIM_PARALEL tane: hepsi birden giderse havuz
    // dolar ve öteki kullanıcıların istekleri bekler.
    const dinamikSayilar = new Map<string, MemberCount>(
      await sinirliParalel(
        satirlar.filter((x) => x.is_dynamic),
        DINAMIK_SAYIM_PARALEL,
        async (g) =>
          [
            g.id,
            await this.repo.ruleCount(
              user.tenantId,
              this.rulesOf(g),
              yetki.scope,
            ),
          ] as [string, MemberCount],
      ),
    );

    return satirlar.map((g) =>
      this.summary(
        g,
        (g.is_dynamic ? dinamikSayilar.get(g.id) : statikSayilar.get(g.id)) ?? {
          inScope: 0,
          outOfScope: 0,
        },
      ),
    );
  }

  /** Çekmece: liste satırı + kural + kapsam içi üyeler. */
  async detail(user: SessionUser, id: string): Promise<GroupDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    this.okumaIzni(yetki.permissions);
    const g = await this.repo.findById(user.tenantId, id);
    if (!g) throw groupErrors.notFound();

    const kurallar = this.rulesOf(g);
    const [sayi, uyeler] = await Promise.all([
      g.is_dynamic
        ? this.repo.ruleCount(user.tenantId, kurallar, yetki.scope)
        : this.repo
            .staticCounts(user.tenantId, [g.id], yetki.scope)
            .then((m) => m.get(g.id) ?? { inScope: 0, outOfScope: 0 }),
      // Dinamikte üst sınır var, statikte yok: gerekçesi MAX_ROWS'un yanında.
      g.is_dynamic
        ? this.repo.ruleMembers(user.tenantId, kurallar, yetki.scope, MAX_ROWS)
        : this.repo.staticMembers(user.tenantId, g.id, yetki.scope),
    ]);

    return {
      ...this.summary(g, sayi),
      rules: kurallar,
      memberRows: uyeler.map((u) => this.member(u)),
      // Gönderim modülü yazılana kadar boş (onaylandı); bkz. groups.types.ts.
      usedIn: [],
      canEdit:
        yetki.permissions.includes(MANAGE) &&
        (yetki.scope.unlimited || sayi.outOfScope === 0),
      // xmin bigint olarak geliyor (sürücü metin veriyor); sözleşme sayı istiyor.
      version: Number(g.version),
    };
  }

  /** Kural önizlemesi: "Şu an N kişi" + ilk 20 kişi. Hiçbir şey yazmaz. */
  async preview(user: SessionUser, dto: PreviewDto): Promise<GroupPreview> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    this.okumaIzni(yetki.permissions);

    // Düzenlenen grubun kayıtlı kuralları: değişmeyen koşullar kapsam denetiminden
    // muaf (bkz. checkRules). Kimlik yoksa ya da grup bulunamazsa muafiyet yok.
    const mevcut = dto.groupId
      ? await this.repo
          .findById(user.tenantId, dto.groupId)
          .then((g) => (g ? this.rulesOf(g) : []))
      : [];

    const kurallar = await this.checkRules(
      user.tenantId,
      dto.rules,
      yetki.scope,
      false,
      mevcut,
    );

    const [sayi, ornek] = await Promise.all([
      this.repo.ruleCount(user.tenantId, kurallar, yetki.scope),
      this.repo.ruleMembers(user.tenantId, kurallar, yetki.scope, SAMPLE),
    ]);

    return { count: sayi.inScope, sample: ornek.map((u) => this.member(u)) };
  }

  // ----------------------------------------------------------------- yazma

  /** Yeni grup. Statikte seçilen üyelerden kapsam içi aktif olanlar yazılır. */
  async create(
    user: SessionUser,
    dto: GroupBodyDto,
    ip: string | null,
  ): Promise<GroupDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const ad = squash(dto.name);
    if (!ad) throw groupErrors.validation({ name: 'required' });
    if (await this.repo.nameTaken(user.tenantId, ad))
      throw groupErrors.nameTaken();

    const dinamik = dto.kind === 'dynamic';
    const kurallar = dinamik
      ? await this.checkRules(user.tenantId, dto.rules, yetki.scope, true)
      : null;
    const uyeler = dinamik
      ? []
      : await this.validMembers(user.tenantId, dto.memberIds, yetki.scope);

    const id = await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        const yeniId = await this.repo.insert(trx, user.tenantId, user.userId, {
          name: ad,
          description: squash(dto.description ?? ''),
          kind: dto.kind,
          rules: kurallar,
        });
        if (uyeler.length > 0) await this.repo.addMembers(trx, yeniId, uyeler);

        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'groupCreated',
          subjectType: 'group',
          subjectId: yeniId,
          meta: { name: ad, kind: dto.kind, members: String(uyeler.length) },
          ip,
        });
        return yeniId;
      }),
    );

    return this.detail(user, id);
  }

  /**
   * Düzenleme. Tür değişmez; statikte yalnız yöneticinin GÖRDÜĞÜ üyeler değiştirilir,
   * kapsam dışı (ve pasif) üyeler olduğu gibi kalır.
   */
  async update(
    user: SessionUser,
    id: string,
    dto: GroupBodyDto,
    ip: string | null,
  ): Promise<GroupDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const g = await this.repo.findById(user.tenantId, id);
    if (!g) throw groupErrors.notFound();
    await this.tamaminiGoruyor(user.tenantId, g, yetki.scope);

    const ad = squash(dto.name);
    if (!ad) throw groupErrors.validation({ name: 'required' });
    if (await this.repo.nameTaken(user.tenantId, ad, g.id))
      throw groupErrors.nameTaken();

    // Mevcut kural da verilir: değişmeyen koşullar yeniden kapsam denetiminden geçmez.
    const kurallar = g.is_dynamic
      ? await this.checkRules(
          user.tenantId,
          dto.rules,
          yetki.scope,
          true,
          this.rulesOf(g),
        )
      : null;

    // Statikte hedef üye kümesi: kapsam içi ve aktif olanlar. Mevcut üyelerle
    // karşılaştırma kilitten SONRA yapılır (aşağıda), yoksa iki yönetici aynı grubu
    // kaydederken birinin eklediği üye diğerinin "silinecek" listesine düşerdi (3.1).
    const hedef = g.is_dynamic
      ? null
      : new Set(
          await this.validMembers(user.tenantId, dto.memberIds, yetki.scope),
        );

    await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        // Satır kilidi: aynı grubu kaydeden ikinci istek burada bekler.
        await this.repo.lockGroup(trx, user.tenantId, g.id);

        // Sürüm denetimi kilitten SONRA ve aynı transaction'dan okunarak yapılır:
        // yoksa iki istek de "sürüm uygun" görüp sırayla yazardı.
        if (dto.version !== undefined) {
          const taze = await this.repo.findById(user.tenantId, g.id, trx);
          if (!taze) throw groupErrors.notFound();
          // Sürücü xmin'i metin veriyor; karşılaştırma sayı üzerinden.
          if (Number(taze.version) !== dto.version) throw groupErrors.version();
        }

        // Fark hesabı kilidin ardında, aynı transaction'dan okunarak yapılır.
        let eklenecek: string[] = [];
        let silinecek: string[] = [];
        if (hedef) {
          const gorunen = new Set(
            (
              await this.repo.staticMembers(
                user.tenantId,
                g.id,
                yetki.scope,
                undefined,
                trx,
              )
            ).map((u) => u.id),
          );
          eklenecek = [...hedef].filter((x) => !gorunen.has(x));
          silinecek = [...gorunen].filter((x) => !hedef.has(x));
        }

        await this.repo.update(trx, user.tenantId, g.id, {
          name: ad,
          description: squash(dto.description ?? ''),
          kind: g.is_dynamic ? 'dynamic' : 'static',
          rules: kurallar,
        });
        if (eklenecek.length > 0)
          await this.repo.addMembers(trx, g.id, eklenecek);
        if (silinecek.length > 0)
          await this.repo.removeMembers(trx, g.id, silinecek);

        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'groupChanged',
          subjectType: 'group',
          subjectId: g.id,
          meta: {
            name: ad,
            added: String(eklenecek.length),
            removed: String(silinecek.length),
          },
          ip,
        });
      }),
    );

    return this.detail(user, g.id);
  }

  /** Üye ekleme (yalnız statik grup). Kapsam dışı ve pasif kişiler atlanır. */
  async addMembers(
    user: SessionUser,
    id: string,
    dto: MembersDto,
    ip: string | null,
  ): Promise<{ added: number }> {
    const { group, scope } = await this.staticGroup(user, id);
    if (group.status !== 'active') throw groupErrors.passive();
    const uyeler = await this.validMembers(user.tenantId, dto.ids, scope);

    const eklendi = await this.repo.transaction(async (trx) => {
      await this.repo.lockGroup(trx, user.tenantId, group.id);
      const n = await this.repo.addMembers(trx, group.id, uyeler);
      if (n > 0) {
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'groupChanged',
          subjectType: 'group',
          subjectId: group.id,
          meta: { name: group.name, added: String(n) },
          ip,
        });
      }
      return n;
    });

    return { added: eklendi };
  }

  /** Üye çıkarma (yalnız statik grup). Kapsam dışı kimlik gönderilirse atlanır. */
  async removeMembers(
    user: SessionUser,
    id: string,
    dto: MembersDto,
    ip: string | null,
  ): Promise<void> {
    const { group, scope } = await this.staticGroup(user, id);
    // Kapsam süzgeci burada da geçerli: görmediğin üyeyi çıkaramazsın.
    const kisiler = await this.people.findManyByIds(
      user.tenantId,
      dto.ids,
      scope,
    );
    const uyeler = kisiler.map((p) => p.id);

    await this.repo.transaction(async (trx) => {
      await this.repo.lockGroup(trx, user.tenantId, group.id);
      const n = await this.repo.removeMembers(trx, group.id, uyeler);
      if (n > 0) {
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'groupChanged',
          subjectType: 'group',
          subjectId: group.id,
          meta: { name: group.name, removed: String(n) },
          ip,
        });
      }
    });
  }

  /**
   * Pasife al / aktifleştir. Pasif grup listede durur ama gönderim kitlesinde
   * seçilemez; üyeleri silinmediği için yeniden açılınca grup aynen geri gelir.
   */
  async setActive(
    user: SessionUser,
    id: string,
    aktif: boolean,
    ip: string | null,
  ): Promise<void> {
    const g = await this.repo.findById(user.tenantId, id);
    if (!g) throw groupErrors.notFound();
    // Zaten istenen durumdaysa sessizce başarı: ekranın iki kez tıklanması hata değil.
    if ((g.status === 'active') === aktif) return;
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    await this.tamaminiGoruyor(user.tenantId, g, yetki.scope);

    await this.repo.transaction(async (trx) => {
      await this.repo.setStatus(trx, user.tenantId, g.id, aktif);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: aktif ? 'groupActivated' : 'groupDeactivated',
        subjectType: 'group',
        subjectId: g.id,
        meta: { name: g.name },
        ip,
      });
    });
  }

  // ------------------------------------------------------------- yardımcılar

  /** Okuma izni: READ_ANY listesindekilerden biri yeterli. */
  private okumaIzni(permissions: readonly string[]): void {
    if (!READ_ANY.some((k) => permissions.includes(k)))
      throw groupErrors.forbidden();
  }

  /**
   * Ad çakışmasını 409'a çevirir. Ad kontrolü transaction'dan ÖNCE yapıldığı için iki
   * istek aynı adı aynı anda yazabilir; o yarışı tablodaki UNIQUE (tenant_id, name)
   * kısıtı yakalar ve Postgres 23505 verir. Eşlenmezse kullanıcı 409 yerine 500 görürdü.
   */
  private async cakismayiCevir<T>(is: () => Promise<T>): Promise<T> {
    try {
      return await is();
    } catch (err) {
      if ((err as { code?: string }).code === '23505')
        throw groupErrors.nameTaken();
      throw err;
    }
  }

  /** Statik grubu bulur; dinamikse üye uçları çalışmaz. */
  private async staticGroup(
    user: SessionUser,
    id: string,
  ): Promise<{ group: GroupRow; scope: Scope }> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const g = await this.repo.findById(user.tenantId, id);
    if (!g) throw groupErrors.notFound();
    if (g.is_dynamic) throw groupErrors.notStatic();

    return { group: g, scope: yetki.scope };
  }

  /**
   * Gönderilen kimliklerden üye olabilecekler: kapsam içi ve AKTİF kişiler.
   * Geri kalanı sessizce atılır (sahte API de böyle davranıyordu): "bu kimlik
   * kapsam dışı" demek, görmeye yetkisi olmayan bir kaydın varlığını bildirmek olurdu.
   */
  private async validMembers(
    tenantId: string,
    ids: readonly string[],
    scope: Scope,
  ): Promise<string[]> {
    if (ids.length === 0 || isEmptyScope(scope)) return [];

    const kisiler = await this.people.findManyByIds(tenantId, ids, scope);
    return kisiler.filter((p) => p.status === 'active').map((p) => p.id);
  }

  /**
   * Kural doğrulaması. DTO alan adı/işleci denetliyor, değerleri denetleyemiyor:
   *   - type/source değeri enum listesinde olmalı
   *   - unit değeri, yöneticinin KAPSAMINDA var olan bir birim olmalı
   *   - 'under' işleci yalnız birim alanında anlamlı
   * @param zorunlu true ise boş kural listesi hata verir (dinamik grup kaydı).
   * @param mevcut Kayıtta duran kural; buradaki koşullar kapsam denetiminden GEÇMEZ.
   */
  private async checkRules(
    tenantId: string,
    rules: readonly GroupRule[],
    scope: Scope,
    zorunlu = false,
    mevcut: readonly GroupRule[] = [],
  ): Promise<GroupRule[]> {
    if (zorunlu && rules.length === 0) {
      throw groupErrors.validation({ rules: 'required' });
    }

    const anahtar = (r: GroupRule) => `${r.field}|${r.op}|${r.value}`;
    const eski = new Set(mevcut.map(anahtar));

    for (const r of rules) {
      if (r.field === 'unit') {
        // Rakam olmayan kimlik ::bigint dönüşümünü patlatır: 500 yerine 422 verilir.
        if (!/^\d+$/.test(r.value)) {
          throw groupErrors.validation({ rules: 'invalidUnit' });
        }
        // Değişmeyen koşul olduğu gibi kabul edilir. Yoksa kapsamı dar bir yönetici,
        // kuralı kendi kapsamı dışındaki bir birime bakan grubun yalnız ADINI
        // değiştirmek istediğinde 422 alır ve grup hiç düzenlenemez hâle gelir.
        if (eski.has(anahtar(r))) continue;
        if (!(await this.units.findById(tenantId, r.value, scope))) {
          throw groupErrors.validation({ rules: 'invalidUnit' });
        }
        continue;
      }
      if (r.op === 'under')
        throw groupErrors.validation({ rules: 'invalidOp' });

      if (r.field === 'type') {
        // Kural artık "rolleri arasında var mı" demek; değer kurumun rol kodu.
        const bulunan = await this.roles.byCodes(tenantId, [r.value]);
        if (bulunan.length === 0)
          throw groupErrors.validation({ rules: 'invalidValue' });
        continue;
      }
      if (!SOURCES.includes(r.value)) {
        throw groupErrors.validation({ rules: 'invalidValue' });
      }
    }

    return [...rules];
  }

  /** jsonb kolonundaki kuralı diziye çevirir: {"all": [...]}. */
  /** Grubun kendisini değiştirme şartı: kapsam dışı etkin üye yok (detaydaki canEdit ile aynı). */
  private async tamaminiGoruyor(
    tenantId: string,
    g: GroupRow,
    scope: Scope,
  ): Promise<void> {
    if (scope.unlimited) return;
    const sayi = g.is_dynamic
      ? await this.repo.ruleCount(tenantId, this.rulesOf(g), scope)
      : (await this.repo.staticCounts(tenantId, [g.id], scope)).get(g.id);
    if ((sayi?.outOfScope ?? 0) > 0) throw groupErrors.outOfScope();
  }

  private rulesOf(g: GroupRow): GroupRule[] {
    return rulesOf(g);
  }

  /** Liste satırı. */
  private summary(g: GroupRow, sayi: MemberCount): GroupSummary {
    return {
      id: g.id,
      name: g.name,
      description: g.description,
      kind: g.is_dynamic ? 'dynamic' : 'static',
      members: sayi.inScope,
      outOfScope: sayi.outOfScope,
      createdBy: g.created_by_name ?? '',
      lastUsedAt: g.last_used_at?.toISOString() ?? null,
      active: g.status === 'active',
    };
  }

  /** Üye satırı. */
  private member(u: MemberRow): GroupMember {
    return {
      id: u.id,
      name: `${u.first_name} ${u.last_name}`.trim(),
      type: u.type,
      unit: u.unit_name,
    };
  }
}
