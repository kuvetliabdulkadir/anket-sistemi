// Kişi uçlarının iş kuralları. Sözleşme: frontend/packages/api/src/people.ts
//
// Okuma kuralları:
//   - Yönetici yalnız kendi kapsamındaki kişileri görür; kapsam dışı kişi "bulunamadı"dır
//   - Liste telefonu yalnız MASKELİ verir; açık numara ayrı uçtan, izin + step-up ile alınır
//   - Dışa aktarma denetim günlüğüne yazılır (kaç satır alındığı dahil)
//
// Kayıt bütünlüğü (tasarım 7.6.4) — ekran "checkDuplicates" ile aynı sonucu önceden gösterir:
//   - Aynı numara ya da aynı sicil/cari kod başka AKTİF kayıtta varsa engellenir
//   - Aynı birimde aynı adlı aktif kişi varsa UYARI verilir; kullanıcı gerekçe yazarsa geçer
//   - Aynı kişi pasif duruyorsa "aktifleştirilsin mi" diye sorulur (yeni kayıt açılmaz)
//   - Düzenlemede: tür değişimi ve ad+telefonun BİRLİKTE değişmesi engellenir, yalnız ad
//     değişikliği gerekçe ister (başka birinin kaydını devralmanın önü kesilir)
//   - Kayıt başkası tarafından değiştirilmişse (sürüm damgası uymuyorsa) 409
//   - Entegrasyondan gelen kayıtta kimlik alanları panelden değiştirilemez
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/api-error.js';
import { formatPhone, maskPhone, normPhone, phoneLast4 } from '../../common/phone.js';
import { fold, normRef, squash, titleCase, trLower } from '../../common/text.js';
import type { DB } from '../../db/types.generated.js';
import type { SessionUser } from '../auth/auth.repository.js';
import { PermissionsService } from '../auth/permissions.service.js';
import { scopeCovers, type Scope } from '../auth/scope.js';
import { STEPUP_PENCERE_MS } from '../auth/stepup.guard.js';
import { UnitsRepository } from '../units/units.repository.js';
import type { BulkDto } from './dto/bulk.dto.js';
import type { PeopleQueryDto } from './dto/people-query.dto.js';
import type { PersonBodyDto } from './dto/person-body.dto.js';
import { PeopleCryptoService } from './people-crypto.service.js';
import {
  PeopleRepository,
  type PeopleFilter,
  type PersonDetailRow,
  type PersonRefRow,
  type PersonRow,
  type PhoneWrite,
} from './people.repository.js';
import type {
  BulkResult,
  DuplicateCheck,
  HistoryRow,
  PeopleListResult,
  PersonDetail,
  PersonListItem,
  PersonRef,
} from './people.types.js';

/** Bir sayfadaki satır sayısı; ekran da bu değeri kullanıyor. */
const PAGE_SIZE = 25;

/** "Telefonu açık görme" izni (hassas: 2FA + step-up ister). */
const REVEAL = 'people.revealPhone';

/** Basit e-posta biçim kontrolü. Tek amacı yazım hatasını yakalamak. */
const EPOSTA = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Geçmişteki alan kodlarının Türkçe karşılığı. Veritabanında İNGİLİZCE kod duruyor:
 * etiket değişince eski satırların anlamı kaymasın (minimum kod değişikliği kuralı).
 */
const ALAN_ADLARI: Record<string, string> = {
  created: 'Kayıt',
  first_name: 'Ad',
  last_name: 'Soyad',
  phone: 'Telefon',
  external_ref: 'Sicil / cari kod',
  unit: 'Birim',
  status: 'Durum',
};

/** Gövdenin tek biçime çevrilmiş hâli (normalize() üretir, kurallar bunun üzerinden işler). */
interface Normalized {
  first: string;
  last: string;
  /** Normalleştirilmiş numara; kullanıcı bu istekte numara yazmadıysa null. */
  phone: string | null;
  /** Alan boş mu değil mi: "boş = mevcut numara kalsın" kuralı buna bakar. */
  phoneTyped: boolean;
  phoneInvalid: boolean;
  ref: string | null;
  email: string | null;
}

const peopleErrors = {
  /** Yok ya da kapsam dışı. */
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'PERSON_NOT_FOUND'),
  /** Alan bazlı doğrulama (ekran ilgili alanı kırmızıya boyar). */
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
  /** Birim yok, pasif ya da yöneticinin kapsamı dışında. */
  unitOutOfScope: () =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'UNIT_OUT_OF_SCOPE'),
  /** Numara ya da sicil/cari kod başka kayıtta. */
  conflict: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_CONFLICT'),
  /** Aynı birimde aynı adlı kişi var, gerekçe yazılmamış. */
  similar: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_SIMILAR'),
  /** Kimlik değişikliği engeli; `identity` hangi kural olduğunu söyler. */
  identity: (kind: string) =>
    new ApiError(HttpStatus.CONFLICT, 'PERSON_IDENTITY', { identity: kind }),
  /** Kaydı başkası değiştirmiş: ekran yeniden yükleyip farkı gösterir. */
  version: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_VERSION'),
  /** Entegrasyondan gelen kayıt panelden pasife alınamaz. */
  lockedSource: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_LOCKED_SOURCE'),
  /** Birimi pasif olan kişi aktifleştirilemez; önce birim açılır. */
  unitPassive: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_UNIT_PASSIVE'),
};

@Injectable()
export class PeopleService {
  constructor(
    private readonly repo: PeopleRepository,
    private readonly units: UnitsRepository,
    private readonly perms: PermissionsService,
    private readonly crypto: PeopleCryptoService,
    private readonly audit: AuditService,
  ) {}

  /** Liste + sayfa bilgisi + ekranın düğmeleri açmak için ihtiyaç duyduğu iki izin. */
  async list(user: SessionUser, query: PeopleQueryDto): Promise<PeopleListResult> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const filter = this.filterOf(query);
    const sayfa = Math.max(1, query.page ?? 1);

    const [satirlar, total] = await Promise.all([
      this.repo.list(user.tenantId, yetki.scope, filter, {
        limit: PAGE_SIZE,
        offset: (sayfa - 1) * PAGE_SIZE,
      }),
      this.repo.count(user.tenantId, yetki.scope, filter),
    ]);

    return {
      items: satirlar.map((p) => this.item(p)),
      total,
      pageSize: PAGE_SIZE,
      canRevealPhone: yetki.permissions.includes('people.revealPhone'),
      canManageUnits: yetki.permissions.includes('units.manage'),
    };
  }

  /** Kişi çekmecesi: liste satırı + e-posta + grup üyelikleri. */
  async detail(user: SessionUser, id: string): Promise<PersonDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kisi = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!kisi) throw peopleErrors.notFound();

    return this.detailOf(kisi, await this.repo.groupIds(kisi.id));
  }

  /**
   * Dışa aktarma: süzgece uyan TÜM satırlar, sayfasız. Telefon burada da maskeli —
   * Excel'e açık numara yazmak, izni olmayan birine numarayı dolaylı yoldan vermek olurdu.
   */
  async exportRows(
    user: SessionUser,
    query: PeopleQueryDto,
    ip: string | null,
  ): Promise<{ items: PersonListItem[] }> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const satirlar = await this.repo.list(
      user.tenantId,
      yetki.scope,
      this.filterOf(query),
    );

    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'peopleExported',
        subjectType: 'people',
        meta: { rows: String(satirlar.length) },
        ip,
      }),
    );

    return { items: satirlar.map((p) => this.item(p)) };
  }

  /**
   * Kaydetmeden önceki kontrol. Hiçbir şey yazmaz; ekran sonucu kullanıcıya gösterip
   * kararı ona bırakır. Kaydetme uçları aynı kontrolü kendileri de çalıştırır —
   * istemciden gelen "kontrol ettim" sözüne güvenilmez.
   */
  async check(
    user: SessionUser,
    dto: PersonBodyDto,
    id?: string,
  ): Promise<DuplicateCheck> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kendisi = id
      ? await this.repo.findById(user.tenantId, id, yetki.scope)
      : null;
    if (id && !kendisi) throw peopleErrors.notFound();

    return this.kontrol(user.tenantId, yetki.scope, dto, kendisi);
  }

  /** Yeni kişi. Kaynak her zaman 'manual' — Excel ve entegrasyon ayrı yollardan yazar. */
  async create(
    user: SessionUser,
    dto: PersonBodyDto,
    ip: string | null,
  ): Promise<PersonDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);

    // "Mevcut kaydı güncelle": kullanıcı benzerlik uyarısında bu kaydı seçti, yenisi açılmaz.
    if (dto.mergeInto) {
      const hedef = await this.repo.findById(
        user.tenantId,
        dto.mergeInto,
        yetki.scope,
      );
      if (!hedef) throw peopleErrors.notFound();
      // Tür hedefin türünde kalır: birleştirme kimlik değiştirme aracı değil.
      return this.yaz(user, yetki.scope, hedef, { ...dto, type: hedef.type }, ip);
    }

    const n = this.normalize(dto);
    this.alanlariDogrula(n, true);
    const birim = await this.birim(user.tenantId, dto.unitId, yetki.scope);

    const kontrol = await this.kontrol(user.tenantId, yetki.scope, dto, null, n);
    if (kontrol.conflicts.length > 0) throw peopleErrors.conflict();
    // Benzer kayıt varsa kullanıcı "farklı kişi" diyip gerekçe yazmadan geçemez.
    if (kontrol.similar.length > 0 && !squash(dto.reason ?? '')) {
      throw peopleErrors.similar();
    }

    const gruplar = await this.repo.staticGroupIds(user.tenantId, dto.groupIds);
    const gerekce = squash(dto.reason ?? '') || null;
    const telefon = this.telefon(n.phone!);

    const id = await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        const yeniId = await this.repo.insertPerson(
          trx,
          user.tenantId,
          {
            type: dto.type,
            firstName: n.first,
            lastName: n.last,
            unitId: birim.id,
            emailEnc: n.email ? this.crypto.encryptEmail(n.email) : null,
            externalRef: n.ref,
            smsOk: dto.smsOk,
            waOk: dto.whatsappOk,
            phone: telefon,
          },
          'manual',
        );

        await this.repo.moveAssignment(trx, yeniId, birim.id, new Date());
        await this.repo.setGroups(trx, yeniId, gruplar, []);
        await this.repo.appendHistory(trx, {
          personId: yeniId,
          field: 'created',
          oldValue: null,
          // Değer yok: geçmişte "Kayıt — → Eklendi" diye görünür, gerekçe varsa yanında.
          newValue: null,
          reason: gerekce,
          changedBy: user.userId,
        });
        await this.denetim(trx, user, 'person.create', yeniId, {
          unitId: birim.id,
          type: dto.type,
        }, ip);

        return yeniId;
      }),
    );

    return this.detail(user, id);
  }

  /** Düzenleme. Kilitli kayıtta yalnız e-posta, izin kutuları ve gruplar değişir. */
  async update(
    user: SessionUser,
    id: string,
    dto: PersonBodyDto,
    ip: string | null,
  ): Promise<PersonDetail> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kendisi = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!kendisi) throw peopleErrors.notFound();

    return this.yaz(user, yetki.scope, kendisi, dto, ip);
  }

  /**
   * Pasife alma. Kişi SİLİNMEZ: eski anket cevapları kişiye bağlı kalır, yalnız yeni
   * gönderimlere girmez. Entegrasyondan gelen kayıt panelden kapatılamaz — kaynağı
   * bir sonraki senkronda yeniden açardı, kullanıcı da neden geri geldiğini anlamazdı.
   */
  async deactivate(user: SessionUser, id: string, ip: string | null): Promise<void> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kisi = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!kisi) throw peopleErrors.notFound();
    if (kisi.source === 'integration') throw peopleErrors.lockedSource();
    // Zaten pasif: hata değil, yapılacak iş yok (ekran iki kez tıklamayı sorun etmesin).
    if (kisi.status !== 'active') return;

    await this.repo.transaction(async (trx) => {
      await this.repo.lockPerson(trx, kisi.id);
      await this.repo.setStatus(trx, kisi.id, false);
      await this.repo.closeAssignment(trx, kisi.id, new Date());
      await this.repo.appendHistory(trx, {
        personId: kisi.id,
        field: 'status',
        oldValue: 'active',
        newValue: 'passive',
        reason: null,
        changedBy: user.userId,
      });
      await this.denetim(trx, user, 'person.deactivate', kisi.id, null, ip);
    });
  }

  /**
   * Yeniden aktifleştirme. İki engel var:
   *   - numarası bu arada başka bir AKTİF kişiye verilmişse açılamaz (tekillik kuralı)
   *   - birimi pasife alınmışsa açılamaz; önce birim açılır (yoksa kişi ağaçta kayıp olur)
   */
  async reactivate(user: SessionUser, id: string, ip: string | null): Promise<void> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kisi = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!kisi) throw peopleErrors.notFound();
    if (kisi.status === 'active') return;

    if (kisi.phone_bidx) {
      const cakisan = await this.repo.findByPhoneIndex(
        user.tenantId,
        kisi.phone_bidx,
        kisi.id,
      );
      if (cakisan.some((r) => r.status === 'active')) throw peopleErrors.conflict();
    }

    const birim = await this.units.findById(
      user.tenantId,
      kisi.unit_id,
      yetki.scope,
    );
    if (!birim) throw peopleErrors.notFound();
    if (birim.status !== 'active') throw peopleErrors.unitPassive();

    await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        await this.repo.lockPerson(trx, kisi.id);
        await this.repo.setStatus(trx, kisi.id, true);
        // Birim geçmişi yeniden açılır: kişi bugünden itibaren yine bu birimde.
        await this.repo.moveAssignment(trx, kisi.id, kisi.unit_id, new Date());
        await this.repo.appendHistory(trx, {
          personId: kisi.id,
          field: 'status',
          oldValue: 'passive',
          newValue: 'active',
          reason: null,
          changedBy: user.userId,
        });
        await this.denetim(trx, user, 'person.reactivate', kisi.id, null, ip);
      }),
    );
  }

  /**
   * Telefonun açık hâli. Sistemdeki en hassas tek işlem: numara şifreli duruyor, bu uç
   * onu çözen tek yer.
   *
   * Üç kapı var ve sırası önemli:
   *   1. "Telefonu açık görme" izni  — yoksa denetim günlüğüne REDDEDİLDİ yazılır
   *   2. TOTP kurulu olmak           — hassas izin 2FA olmadan kullanılamaz
   *   3. Son 5 dakikada kod girilmiş olmak (step-up) — oturum 8 saat açık duruyor
   *
   * İzin kontrolü neden guard'da değil: guard isteği handler'a hiç sokmadan reddeder,
   * o zaman "kim denedi" kaydı tutulamaz. KVKK tarafında tam da bunu bilmek gerekiyor,
   * bu yüzden üç kapı da burada ve reddedilen denemeler de yazılıyor. Rotada yalnız
   * "Kişileri yönet" izni aranıyor; hassas izin kuralı (2FA zorunluluğu) burada,
   * PermissionGuard'daki kuralın aynısı olarak tekrarlanıyor.
   */
  async revealPhone(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<{ phone: string }> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kisi = await this.repo.findById(user.tenantId, id, yetki.scope);

    if (!yetki.permissions.includes(REVEAL)) {
      await this.reddedildi(user, kisi, 'no_permission', ip);
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', { permission: REVEAL });
    }
    if (!user.totpConfirmed) {
      await this.reddedildi(user, kisi, 'no_totp', ip);
      throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED', { permission: REVEAL });
    }
    // Step-up istemek bir reddetme değil, "şu an sen misin" sorusu: günlüğe yazılmaz.
    const tazeMi =
      user.stepupAt != null &&
      Date.now() - user.stepupAt.getTime() < STEPUP_PENCERE_MS;
    if (!tazeMi) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'STEPUP_REQUIRED', {
        windowSeconds: String(STEPUP_PENCERE_MS / 1000),
      });
    }

    // Kapsam dışı kişi ve numarası olmayan kişi aynı yanıtı verir: "bulunamadı".
    // Burada bir şey açılmadığı için günlüğe de yazılmaz.
    if (!kisi) throw peopleErrors.notFound();
    const sifreli = await this.repo.phoneEncOf(user.tenantId, kisi.id, yetki.scope);
    if (!sifreli) throw peopleErrors.notFound();

    let acik: string;
    try {
      acik = this.crypto.decryptPhone(sifreli);
    } catch {
      // Anahtar değişmiş ya da kayıt bozuk: numara "yok" sayılır, 500 verilmez.
      throw peopleErrors.notFound();
    }

    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'phoneRevealed',
        subjectType: 'person',
        subjectId: kisi.id,
        // Günlüğe AÇIK numara yazılmaz: denetim kaydı, numaranın ikinci bir kopyası olmaz.
        meta: { phone: maskPhone(kisi.phone_last4) ?? '—' },
        ip,
      }),
    );

    return { phone: formatPhone(acik) };
  }

  /** Reddedilen "telefonu göster" denemesi. Kişi kapsam dışıysa kimliği yazılmaz. */
  private async reddedildi(
    user: SessionUser,
    kisi: PersonDetailRow | null,
    reason: string,
    ip: string | null,
  ): Promise<void> {
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'phoneRevealed',
        subjectType: 'person',
        subjectId: kisi?.id ?? null,
        meta: { result: 'denied', reason },
        ip,
      }),
    );
  }

  /** Kişi geçmişi. Alan kodları ve durum değerleri burada Türkçeye çevrilir. */
  async history(user: SessionUser, id: string): Promise<HistoryRow[]> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kisi = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!kisi) throw peopleErrors.notFound();

    const satirlar = await this.repo.historyOf(kisi.id);
    return satirlar.map((h) => ({
      at: h.changed_at.toISOString(),
      // Kullanıcı silinmiş olabilir (LEFT JOIN): geçmiş satırı yine görünür.
      by: h.by_name ?? '—',
      field: ALAN_ADLARI[h.field] ?? h.field,
      from: this.gecmisDeger(h.field, h.old_value),
      to: this.gecmisDeger(h.field, h.new_value, h.field === 'created' ? 'Eklendi' : '—'),
      reason: h.reason,
    }));
  }

  /**
   * Toplu işlem: gruba ekle, birim değiştir, pasife al. Hata vermek yerine sayar —
   * 200 kişilik seçimde tek kilitli kayıt yüzünden işlemin tamamı iptal olmaz.
   * "Atlandı" sayısına girenler: kapsam dışı, kilitli kaynak, zaten öyle olanlar.
   */
  async bulk(
    user: SessionUser,
    dto: BulkDto,
    ip: string | null,
  ): Promise<BulkResult> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);

    // Hedef (grup/birim) baştan doğrulanır: yanlışsa hiç kimseye dokunulmadan hata döner.
    let grupId: string | null = null;
    let birim: { id: string; name: string } | null = null;

    if (dto.action === 'addToGroup') {
      const bulunan = await this.repo.staticGroupIds(
        user.tenantId,
        dto.value ? [dto.value] : [],
      );
      grupId = bulunan[0] ?? null;
      if (!grupId) throw peopleErrors.validation({ value: 'invalid' });
    }
    if (dto.action === 'changeUnit') {
      if (!dto.value) throw peopleErrors.validation({ value: 'required' });
      birim = await this.birim(user.tenantId, dto.value, yetki.scope);
    }

    const kisiler = await this.repo.findManyByIds(
      user.tenantId,
      dto.ids,
      yetki.scope,
    );
    const bulunanlar = new Map(kisiler.map((p) => [p.id, p]));

    let done = 0;
    let skipped = 0;
    const an = new Date();

    await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        for (const id of dto.ids) {
          const p = bulunanlar.get(id);
          // Kapsam dışı ya da olmayan kimlik: sessizce atlanır (varlığını bile söylemeyiz).
          if (!p) {
            skipped += 1;
            continue;
          }
          const kilitli = p.source === 'integration';

          if (dto.action === 'addToGroup') {
            // Gruba eklemek kimlik alanına dokunmaz; kilitli kayıt da gruba girebilir.
            const eklendi = await this.repo.addToGroup(trx, grupId!, p.id);
            if (eklendi) done += 1;
            else skipped += 1;
            continue;
          }

          if (dto.action === 'changeUnit') {
            if (kilitli || p.unit_id === birim!.id) {
              skipped += 1;
              continue;
            }
            await this.repo.setUnit(trx, p.id, birim!.id);
            await this.repo.moveAssignment(trx, p.id, birim!.id, an);
            await this.repo.appendHistory(trx, {
              personId: p.id,
              field: 'unit',
              oldValue: p.unit_name,
              newValue: birim!.name,
              reason: null,
              changedBy: user.userId,
            });
            done += 1;
            continue;
          }

          if (kilitli || p.status !== 'active') {
            skipped += 1;
            continue;
          }
          await this.repo.setStatus(trx, p.id, false);
          await this.repo.closeAssignment(trx, p.id, an);
          await this.repo.appendHistory(trx, {
            personId: p.id,
            field: 'status',
            oldValue: 'active',
            newValue: 'passive',
            reason: null,
            changedBy: user.userId,
          });
          done += 1;
        }

        // Tek denetim satırı: kaç kişiye dokunuldu, hangi işlem, hangi hedef.
        await this.denetim(trx, user, 'person.bulk', null, {
          op: dto.action,
          value: dto.value ?? null,
          done: String(done),
          skipped: String(skipped),
        }, ip);
      }),
    );

    return { done, skipped };
  }

  /** Geçmişte gösterilecek değer; durum kodları Türkçeye çevrilir, boşluk tire olur. */
  private gecmisDeger(field: string, deger: string | null, bos = '—'): string {
    if (deger === null || deger === '') return bos;
    if (field === 'status') return deger === 'active' ? 'Aktif' : 'Pasif';
    return deger;
  }

  // --- Yazmanın ortak gövdesi ---

  /**
   * Var olan kaydı günceller: düzenleme ucu ve "mevcut kaydı güncelle" (mergeInto) aynı
   * yoldan geçer. Sürüm damgası yalnız gövdede geldiyse aranır — mergeInto'da ekranın
   * elinde hedefin damgası yoktur.
   */
  private async yaz(
    user: SessionUser,
    scope: Scope,
    kendisi: PersonDetailRow,
    dto: PersonBodyDto,
    ip: string | null,
  ): Promise<PersonDetail> {
    if (dto.version && dto.version !== kendisi.updated_at.toISOString()) {
      throw peopleErrors.version();
    }

    const kilitli = kendisi.source === 'integration';
    const n = this.normalize(dto);
    const gruplar = await this.repo.staticGroupIds(user.tenantId, dto.groupIds);
    const mevcutGruplar = await this.repo.groupIds(kendisi.id);
    const eposta = n.email ? this.crypto.encryptEmail(n.email) : null;

    if (kilitli) {
      this.alanlariDogrula(n, false, true);
      await this.repo.transaction(async (trx) => {
        await this.repo.lockPerson(trx, kendisi.id);
        await this.repo.updateContact(trx, kendisi.id, {
          emailEnc: eposta,
          smsOk: dto.smsOk,
          waOk: dto.whatsappOk,
        });
        await this.repo.setGroups(trx, kendisi.id, gruplar, mevcutGruplar);
        await this.denetim(trx, user, 'person.update', kendisi.id, { locked: true }, ip);
      });
      return this.detail(user, kendisi.id);
    }

    this.alanlariDogrula(n, false);
    const birim = await this.birim(user.tenantId, dto.unitId, scope);

    const kontrol = await this.kontrol(user.tenantId, scope, dto, kendisi, n);
    if (kontrol.conflicts.length > 0) throw peopleErrors.conflict();
    if (kontrol.identity) throw peopleErrors.identity(kontrol.identity);

    const gerekce = squash(dto.reason ?? '') || null;
    const telefon = n.phone ? this.telefon(n.phone) : undefined;
    const degisenler = this.degisiklikler(kendisi, n, birim, telefon);

    await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        await this.repo.lockPerson(trx, kendisi.id);
        await this.repo.updatePerson(trx, kendisi.id, {
          type: dto.type,
          firstName: n.first,
          lastName: n.last,
          unitId: birim.id,
          emailEnc: eposta,
          externalRef: n.ref,
          smsOk: dto.smsOk,
          waOk: dto.whatsappOk,
          phone: telefon,
        });

        if (birim.id !== kendisi.unit_id) {
          await this.repo.moveAssignment(trx, kendisi.id, birim.id, new Date());
        }
        await this.repo.setGroups(trx, kendisi.id, gruplar, mevcutGruplar);

        for (const d of degisenler) {
          await this.repo.appendHistory(trx, {
            personId: kendisi.id,
            field: d.field,
            oldValue: d.from,
            newValue: d.to,
            // Gerekçe yalnız ad değişikliğine yazılır; birim/telefon değişimi gerekçe istemez.
            reason: d.field === 'first_name' || d.field === 'last_name' ? gerekce : null,
            changedBy: user.userId,
          });
        }

        await this.denetim(trx, user, 'person.update', kendisi.id, {
          fields: degisenler.map((d) => d.field).join(',') || null,
        }, ip);
      }),
    );

    return this.detail(user, kendisi.id);
  }

  /** Geçmişe yazılacak değişiklikler. Telefon değerleri MASKELİ tutulur. */
  private degisiklikler(
    eski: PersonDetailRow,
    n: Normalized,
    birim: { id: string; name: string },
    telefon?: PhoneWrite,
  ): { field: string; from: string | null; to: string | null }[] {
    const satirlar = [
      { field: 'first_name', from: eski.first_name, to: n.first },
      { field: 'last_name', from: eski.last_name, to: n.last },
      { field: 'external_ref', from: eski.external_ref, to: n.ref },
    ].filter((d) => (d.from ?? '') !== (d.to ?? ''));

    // Birim karşılaştırması kimlik üzerinden: iki ayrı birimin adı aynı olabilir.
    if (birim.id !== eski.unit_id) {
      satirlar.push({ field: 'unit', from: eski.unit_name, to: birim.name });
    }
    // Numara değişti mi: kör indeks karşılaştırılır (son 4 hane aynı kalabilir).
    const telefonDegisti =
      telefon && (!eski.phone_bidx || !telefon.bidx.equals(eski.phone_bidx));
    if (telefon && telefonDegisti) {
      satirlar.push({
        field: 'phone',
        from: maskPhone(eski.phone_last4),
        to: maskPhone(telefon.last4),
      });
    }
    return satirlar;
  }

  // --- Bütünlük kontrolü ---

  /** Çakışma, benzerlik, pasif eşleşme ve kimlik kuralları tek yerde. */
  private async kontrol(
    tenantId: string,
    scope: Scope,
    dto: PersonBodyDto,
    kendisi: PersonDetailRow | null,
    hazir?: Normalized,
  ): Promise<DuplicateCheck> {
    const n = hazir ?? this.normalize(dto);
    const bidx = n.phone ? this.crypto.phoneIndex(n.phone) : null;

    const conflicts: DuplicateCheck['conflicts'] = [];
    let inactive: PersonRef | null = null;

    if (bidx) {
      const satirlar = await this.repo.findByPhoneIndex(
        tenantId,
        bidx,
        kendisi?.id,
      );
      const aktif = satirlar.find((r) => r.status === 'active');
      if (aktif) conflicts.push({ field: 'phone', person: this.ref(aktif, scope) });
      // Pasif kayıtta numara engel değil (şemadaki tekillik yalnız aktifleri kapsar);
      // yeni kayıtta kullanıcıya "aynı kişi pasif duruyor" diye sorulur.
      else if (!kendisi && satirlar[0]) inactive = this.ref(satirlar[0], scope);
    }

    if (n.ref) {
      const satirlar = await this.repo.findByExternalRef(
        tenantId,
        n.ref,
        kendisi?.id,
      );
      const eslesen = satirlar[0];
      if (eslesen) {
        // Sicil/cari kod tekilliği pasif kayıtları DA kapsıyor (persons_extref_uq),
        // o yüzden pasif eşleşme düzenlemede kesin engeldir.
        if (eslesen.status === 'active' || kendisi) {
          conflicts.push({ field: 'externalRef', person: this.ref(eslesen, scope) });
        } else {
          inactive ??= this.ref(eslesen, scope);
        }
      }
    }

    // Kesin çakışma varken benzerlik uyarısı gürültüdür: kayıt zaten geçmeyecek.
    const similar =
      conflicts.length > 0
        ? []
        : (
            await this.repo.findSimilar(
              tenantId,
              scope,
              dto.unitId,
              fold(`${n.first} ${n.last}`),
              kendisi?.id,
            )
          ).map((r) => this.ref(r, scope));

    return {
      conflicts,
      similar,
      inactive,
      identity: this.kimlik(dto, n, bidx, kendisi),
      normalized: { firstName: n.first, lastName: n.last, phone: n.phone },
      phoneInvalid: n.phoneInvalid,
    };
  }

  /**
   * Kimlik değişikliği kuralları (yalnız düzenlemede):
   *   - tür değişimi      → engel (çalışan kaydı müşteriye çevrilemez; raporlar buna bağlı)
   *   - ad + telefon      → engel (bu artık başka biri; yeni kayıt açılmalı)
   *   - yalnız ad         → gerekçe ister (evlilik, yazım düzeltmesi…)
   *
   * Telefonun değişip değişmediği kör indeksle anlaşılır: numara ÇÖZÜLMEZ.
   */
  private kimlik(
    dto: PersonBodyDto,
    n: Normalized,
    bidx: Buffer | null,
    kendisi: PersonDetailRow | null,
  ): DuplicateCheck['identity'] {
    if (!kendisi) return null;

    const adDegisti =
      trLower(`${kendisi.first_name} ${kendisi.last_name}`) !==
      trLower(`${n.first} ${n.last}`);
    const telefonDegisti = bidx
      ? !kendisi.phone_bidx || !bidx.equals(kendisi.phone_bidx)
      : false;

    if (kendisi.type !== dto.type) return 'typeChange';
    if (adDegisti && telefonDegisti) return 'blocked';
    if (adDegisti && !squash(dto.reason ?? '')) return 'reasonRequired';
    return null;
  }

  /** Çakışma bildiriminde görünen kayıt; kapsam dışındaysa kimliği gizlenir. */
  private ref(r: PersonRefRow, scope: Scope): PersonRef {
    const gorunur = scopeCovers(scope, r.unit_path);
    return {
      id: gorunur ? r.id : '',
      name: gorunur ? `${r.first_name} ${r.last_name}` : '',
      unit: gorunur ? r.unit_name : '',
      phoneLast4: r.phone_last4,
      source: r.source,
      active: r.status === 'active',
    };
  }

  // --- Küçük yardımcılar ---

  /** Gövdenin tek biçime çevrilmiş hâli (ekrandaki kurallarla birebir aynı). */
  private normalize(dto: PersonBodyDto): Normalized {
    const yazildi = dto.phone.trim().length > 0;
    const phone = yazildi ? normPhone(dto.phone) : null;

    return {
      first: titleCase(dto.firstName),
      last: titleCase(dto.lastName),
      phone,
      phoneTyped: yazildi,
      phoneInvalid: yazildi && !phone,
      ref: normRef(dto.externalRef) || null,
      email: squash(dto.email) || null,
    };
  }

  /** Normalleştirilmiş numara → üç kolonun değeri. */
  private telefon(phone: string): PhoneWrite {
    return {
      enc: this.crypto.encryptPhone(phone),
      bidx: this.crypto.phoneIndex(phone),
      last4: phoneLast4(phone),
    };
  }

  /**
   * Alan bazlı doğrulama. Biçim kontrolleri DTO'da; burada "boş olamaz" ve numara/e-posta
   * geçerliliği var. Yeni kayıtta telefon ZORUNLU: anket gönderimi SMS üzerinden yürüyor.
   */
  private alanlariDogrula(n: Normalized, yeni: boolean, kilitli = false): void {
    const hatalar: Record<string, string> = {};

    if (!kilitli) {
      if (!n.first) hatalar.firstName = 'required';
      if (!n.last) hatalar.lastName = 'required';
      // Sıra önemli: geçersiz numara "invalid" kalsın, "required" ile ezilmesin.
      if (n.phoneInvalid) hatalar.phone = 'invalid';
      else if (yeni && !n.phone) hatalar.phone = 'required';
    }
    if (n.email && !EPOSTA.test(n.email)) hatalar.email = 'invalid';

    if (Object.keys(hatalar).length > 0) throw peopleErrors.validation(hatalar);
  }

  /** Hedef birim: var olmalı, AKTİF olmalı ve yöneticinin kapsamında olmalı. */
  private async birim(
    tenantId: string,
    unitId: string,
    scope: Scope,
  ): Promise<{ id: string; name: string }> {
    const birim = await this.units.findById(tenantId, unitId, scope);
    // Pasif birime kişi bağlanamaz: birim pasife alınırken "aktif kişisi yok" diye
    // kontrol ediliyor, sonradan kişi eklenmesi o kuralı arkadan dolanmak olurdu.
    if (!birim || birim.status !== 'active') throw peopleErrors.unitOutOfScope();
    return { id: birim.id, name: birim.name };
  }

  /**
   * Kontrol ile yazma arasına başka bir istek girip aynı numarayı/kodu alabilir.
   * Son söz veritabanındaki tekillik kısıtlarında: o hatayı 500 yerine 409 yapar.
   */
  private async cakismayiCevir<T>(is: () => Promise<T>): Promise<T> {
    try {
      return await is();
    } catch (err) {
      const pg = err as { code?: string; constraint?: string };
      if (
        pg?.code === '23505' &&
        (pg.constraint === 'persons_phone_uq' || pg.constraint === 'persons_extref_uq')
      ) {
        throw peopleErrors.conflict();
      }
      throw err;
    }
  }

  /** Denetim kaydı. Transaction içinde çağrılır (hash zinciri kilidi oradadır). */
  private async denetim(
    trx: Kysely<DB>,
    user: SessionUser,
    action: string,
    /** Toplu işlemde tek bir özne yok: null geçilir. */
    subjectId: string | null,
    meta: Record<string, unknown> | null,
    ip: string | null,
  ): Promise<void> {
    await this.audit.append(trx, {
      tenantId: user.tenantId,
      actorId: user.userId,
      action,
      subjectType: 'person',
      subjectId,
      meta,
      ip,
    });
  }

  /** Sorgu parametreleri → repository süzgeci (varsayılan: yalnız aktifler). */
  private filterOf(q: PeopleQueryDto): PeopleFilter {
    return {
      q: q.q?.trim() || undefined,
      type: q.type,
      unitId: q.unitId,
      source: q.source,
      status: q.status ?? 'active',
      phone: q.phone,
    };
  }

  /** Satır → sözleşmedeki PersonListItem. */
  private item(p: PersonRow): PersonListItem {
    return {
      id: p.id,
      firstName: p.first_name,
      lastName: p.last_name,
      type: p.type,
      unitId: p.unit_id,
      unitName: p.unit_name,
      // Son 4 hane kolonda düz duruyor; maskeyi çizmek için numara çözülmüyor.
      phoneMasked: p.phone_last4 ? `•••• ${p.phone_last4}` : null,
      externalRef: p.external_ref,
      smsOk: p.sms_ok,
      source: p.source,
      active: p.status === 'active',
      updatedAt: p.updated_at.toISOString(),
    };
  }

  private detailOf(p: PersonDetailRow, groupIds: string[]): PersonDetail {
    return {
      ...this.item(p),
      email: this.crypto.decryptEmail(p.email_enc),
      whatsappOk: p.wa_ok,
      groupIds,
      // Sürüm damgası updated_at: ayrı bir sayaç kolonu tutmaya gerek yok.
      version: p.updated_at.toISOString(),
      locked: p.source === 'integration',
    };
  }
}
