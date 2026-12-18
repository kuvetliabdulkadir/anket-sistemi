// Kişi uçlarının iş kuralları. Sözleşme: frontend/packages/api/src/people.ts
// Toplu işlem people-bulk.service.ts'te, telefon açma phone-reveal.service.ts'te (18 Kasım'da ayrıldı).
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
import { Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import { fold, squash } from '../../../common/text/text.js';
import type { DB } from '../../../db/types.generated.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { scopeCoversPerson, typesAllow, type Scope } from '../../auth/lib/scope.js';
import { PersonRolesRepository } from '../../person-roles/repositories/person-roles.repository.js';
import { UnitsRepository } from '../../units/repositories/units.repository.js';
import type { PeopleQueryDto } from '../dto/people-query.dto.js';
import type { PersonBodyDto } from '../dto/person-body.dto.js';
import { PeopleCryptoService } from './people-crypto.service.js';
import { aktifBirim, kisiCakismasiniCevir, kisiDenetimi, peopleErrors } from '../lib/people-shared.js';
import {
  fieldErrors,
  identityIssue,
  normalizePerson,
  personChanges,
  phoneWrite,
  type Normalized,
} from '../lib/person-rules.js';
import {
  PeopleRepository,
  type PeopleFilter,
  type BlockRow,
  type PersonDetailRow,
  type PersonRefRow,
  type PersonRow,
} from '../repositories/people.repository.js';
import type {
  ChannelBlock,
  DuplicateCheck,
  HistoryRow,
  PeopleListResult,
  PersonDetail,
  PersonListItem,
  PersonRef,
} from '../people.types.js';

/** Bir sayfadaki satır sayısı; ekran da bu değeri kullanıyor. */
const PAGE_SIZE = 25;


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


@Injectable()
export class PeopleService {
  constructor(
    private readonly repo: PeopleRepository,
    private readonly units: UnitsRepository,
    private readonly perms: PermissionsService,
    private readonly crypto: PeopleCryptoService,
    private readonly audit: AuditService,
    private readonly roles: PersonRolesRepository,
  ) {}

  /**
   * Gövdedeki rol kodlarını yazılacak rol kimliklerine çevirir.
   *
   * `roles` gönderilmezse kişinin rolleri SİLİNMEZ; varsa eski `type` alanı kümeye
   * EKLENİR. Böylece rolü bilmeyen eski bir çağrı kimsenin rolünü düşürmez. Eklemede
   * ne `roles` ne `type` varsa 422 `roles: required`.
   *
   * `roles` gönderilirse küme odur; ÇIKARILAN rol için ayrı kural işler
   * (bkz. `rolCikarmaKurali`): eklemek serbest, geçmişe geçmiş rolü çıkarmak engelli.
   */
  private async rolKimlikleri(
    tenantId: string,
    dto: PersonBodyDto,
    mevcutKodlar: readonly string[] | null,
    scope: Scope,
  ): Promise<{ ids: string[]; codes: string[] } | null> {
    let istenen: string[];
    if (dto.roles) {
      istenen = [...new Set(dto.roles.map((r) => r.trim()).filter(Boolean))];
    } else {
      // Düzenlemede eklenecek bir şey yoksa roller olduğu gibi kalır.
      if (mevcutKodlar !== null && (!dto.type || mevcutKodlar.includes(dto.type))) return null;
      istenen = [...new Set([...(mevcutKodlar ?? []), ...(dto.type ? [dto.type] : [])])];
    }
    if (istenen.length === 0) throw peopleErrors.validation({ roles: 'required' });
    // Kişi türü kapsamı: eklenen ya da çıkarılan her rol yöneticinin türlerinde olmalı
    // ("yalnız bayi" yönetici çalışan açamaz, kişinin çalışan rolünü de kaldıramaz)
    const eski = mevcutKodlar ?? [];
    const degisen = [
      ...istenen.filter((r) => !eski.includes(r)),
      ...eski.filter((r) => !istenen.includes(r)),
    ];
    if (!typesAllow(scope, degisen)) throw peopleErrors.validation({ roles: 'scope' });

    const bulunan = await this.roles.byCodes(tenantId, istenen);
    if (bulunan.length !== istenen.length) throw peopleErrors.validation({ roles: 'unknown' });

    // Pasif rol YENİ atanamaz; kişi zaten taşıyorsa korunur (3. adımın kuralı).
    const yeniPasif = bulunan.filter(
      (r) => r.status === 'passive' && !(mevcutKodlar ?? []).includes(r.code),
    );
    if (yeniPasif.length > 0) throw peopleErrors.validation({ roles: 'passive' });

    return { ids: bulunan.map((r) => r.id), codes: bulunan.map((r) => r.code) };
  }

  /**
   * Rol çıkarma kuralı — eski "tür değiştirilemez" engelinin yerini alır.
   *
   * Rol EKLEMEK serbest: kişi zaten o işi yapıyordur, geçmişi bozmaz. ÇIKARMAK ise
   * yalnız o rolle hiç davet/cevap üretilmemişse serbest; üretilmişse rapor kırılımı
   * sahipsiz kalacağı için engellenir.
   *
   * Eş zamanlılık: kişi satırı kilitlendikten SONRA aynı transaction'da çağrılır. Davet
   * yazımı da kişiyi kilitlediği için ya davet önce biter ve burada görülür, ya da davet
   * bu transaction'ı bekler ve yeni rolü okur. Roller de kilit altında yeniden okunur.
   */
  private async rolCikarmaKurali(
    trx: Kysely<DB>,
    tenantId: string,
    personId: string,
    yeniKodlar: readonly string[],
  ): Promise<void> {
    const mevcutKodlar = await this.roles.personCodes(tenantId, personId, trx);
    const cikan = mevcutKodlar.filter((k) => !yeniKodlar.includes(k));
    if (cikan.length === 0) return;

    const kullanilan = await this.roles.usedCodes(trx, personId, cikan);
    if (kullanilan.length > 0) {
      throw peopleErrors.validation({ roles: 'inUse' });
    }
  }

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

    const engeller = await this.repo.channelBlocks(user.tenantId, kisi.phone_bidx, kisi.email_bidx);
    return this.detailOf(kisi, await this.repo.groupIds(kisi.id), engeller);
  }

  /**
   * Kanal engelini kaldırır (ör. numara aslında geçerli, kişi WhatsApp'a geçti). İzin anahtarından
   * ayrıdır: engel numaraya / adrese bağlı; numara değişince zaten geçersizleşir.
   */
  async unblock(
    user: SessionUser,
    id: string,
    channel: ChannelBlock['channel'],
    ip: string | null,
  ): Promise<void> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kisi = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!kisi) throw peopleErrors.notFound();
    const bidx = channel === 'email' ? kisi.email_bidx : kisi.phone_bidx;
    if (!bidx) return;
    await this.repo.transaction(async (trx) => {
      const sebep = await this.repo.removeBlock(trx, user.tenantId, channel, bidx);
      if (sebep)
        await this.denetim(trx, user, 'person.unblock', kisi.id, { channel, block: sebep }, ip);
    });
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

    const n = normalizePerson(dto);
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
    const telefon = phoneWrite(this.crypto, n.phone!);
    const rolYazimi = await this.rolKimlikleri(user.tenantId, dto, null, yetki.scope);

    const id = await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        const yeniId = await this.repo.insertPerson(
          trx,
          user.tenantId,
          {
            firstName: n.first,
            lastName: n.last,
            unitId: birim.id,
            email: this.crypto.emailWrite(n.email),
            externalRef: n.ref,
            smsOk: dto.smsOk,
            waOk: dto.whatsappOk,
            emailOk: dto.emailOk,
            phone: telefon,
          },
          'manual',
        );

        await this.roles.setPersonRoles(trx, yeniId, rolYazimi?.ids ?? []);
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
          roles: rolYazimi?.codes ?? [],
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

  /** Kişi geçmişi. Alan kodları ve durum değerleri burada Türkçeye çevrilir. */
  async history(user: SessionUser, id: string): Promise<HistoryRow[]> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kisi = await this.repo.findById(user.tenantId, id, yetki.scope);
    if (!kisi) throw peopleErrors.notFound();

    const satirlar = await this.repo.historyOf(kisi.id);
    return satirlar.map((h) => ({
      at: h.changed_at.toISOString(),
      // Kullanıcı silinmiş olabilir (LEFT JOIN): geçmiş satırı yine görünür.
      by: h.by_name ?? 'Sistem', // kullanıcısız değişiklik (içe aktarma, gece temizliği)
      field: ALAN_ADLARI[h.field] ?? h.field,
      from: this.gecmisDeger(h.field, h.old_value),
      to: this.gecmisDeger(h.field, h.new_value, h.field === 'created' ? 'Eklendi' : '—'),
      reason: h.reason,
    }));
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
    const n = normalizePerson(dto);
    const gruplar = await this.repo.staticGroupIds(user.tenantId, dto.groupIds);
    const mevcutGruplar = await this.repo.groupIds(kendisi.id);
    const eposta = this.crypto.emailWrite(n.email);

    if (kilitli) {
      this.alanlariDogrula(n, false, true);
      await this.repo.transaction(async (trx) => {
        await this.repo.lockPerson(trx, kendisi.id);
        await this.repo.updateContact(trx, kendisi.id, {
          email: eposta,
          smsOk: dto.smsOk,
          waOk: dto.whatsappOk,
            emailOk: dto.emailOk,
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
    const telefon = n.phone ? phoneWrite(this.crypto, n.phone) : undefined;
    const degisenler = personChanges(kendisi, n, birim, telefon);
    const mevcutRoller = await this.roles.personCodes(user.tenantId, kendisi.id);
    const rolYazimi = await this.rolKimlikleri(user.tenantId, dto, mevcutRoller, scope);

    await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        await this.repo.lockPerson(trx, kendisi.id);
        if (rolYazimi) {
          await this.rolCikarmaKurali(trx, user.tenantId, kendisi.id, rolYazimi.codes);
        }
        await this.repo.updatePerson(trx, kendisi.id, {
          firstName: n.first,
          lastName: n.last,
          unitId: birim.id,
          email: eposta,
          externalRef: n.ref,
          smsOk: dto.smsOk,
          waOk: dto.whatsappOk,
            emailOk: dto.emailOk,
          phone: telefon,
        });

        if (rolYazimi) await this.roles.setPersonRoles(trx, kendisi.id, rolYazimi.ids);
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

  // --- Bütünlük kontrolü ---

  /** Çakışma, benzerlik, pasif eşleşme ve kimlik kuralları tek yerde. */
  private async kontrol(
    tenantId: string,
    scope: Scope,
    dto: PersonBodyDto,
    kendisi: PersonDetailRow | null,
    hazir?: Normalized,
  ): Promise<DuplicateCheck> {
    const n = hazir ?? normalizePerson(dto);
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
      identity: identityIssue(kendisi, n, bidx, dto.reason ?? null),
      normalized: { firstName: n.first, lastName: n.last, phone: n.phone },
      phoneInvalid: n.phoneInvalid,
    };
  }

  /** Çakışma bildiriminde görünen kayıt; kapsam dışındaysa kimliği gizlenir. */
  private ref(r: PersonRefRow, scope: Scope): PersonRef {
    const gorunur = scopeCoversPerson(scope, r.unit_path, r.roles);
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

  /**
   * Alan bazlı doğrulama. Biçim kontrolleri DTO'da; burada "boş olamaz" ve numara/e-posta
   * geçerliliği var. Yeni kayıtta telefon ZORUNLU: anket gönderimi SMS üzerinden yürüyor.
   */
  private alanlariDogrula(n: Normalized, yeni: boolean, kilitli = false): void {
    const hatalar = fieldErrors(n, yeni, kilitli);
    if (Object.keys(hatalar).length > 0) throw peopleErrors.validation(hatalar);
  }

  /** Hedef birim: var olmalı, AKTİF olmalı ve yöneticinin kapsamında olmalı (people-shared.ts). */
  private birim(tenantId: string, unitId: string, scope: Scope): Promise<{ id: string; name: string }> {
    return aktifBirim(this.units, tenantId, unitId, scope);
  }

  /** Tekillik ihlalini 409'a çevirir (people-shared.ts). */
  private cakismayiCevir<T>(is: () => Promise<T>): Promise<T> {
    return kisiCakismasiniCevir(is);
  }

  /** Denetim kaydı (people-shared.ts). Transaction içinde çağrılır. */
  private denetim(
    trx: Kysely<DB>,
    user: SessionUser,
    action: AuditAction,
    subjectId: string | null,
    meta: Record<string, unknown> | null,
    ip: string | null,
  ): Promise<void> {
    return kisiDenetimi(this.audit, trx, user, action, subjectId, meta, ip);
  }

  /** Sorgu parametreleri → repository süzgeci (varsayılan: yalnız aktifler). */
  private filterOf(q: PeopleQueryDto): PeopleFilter {
    return {
      q: q.q?.trim() || undefined,
      type: q.type,
      roles: q.roles
        ?.split(',')
        .map((r) => r.trim())
        .filter(Boolean),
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
      roles: p.roles,
      unitId: p.unit_id,
      unitName: p.unit_name,
      // Son 4 hane kolonda düz duruyor; maskeyi çizmek için numara çözülmüyor.
      phoneMasked: p.phone_last4 ? `•••• ${p.phone_last4}` : null,
      externalRef: p.external_ref,
      smsOk: p.sms_ok,
      whatsappOk: p.wa_ok,
      emailOk: p.email_ok,
      source: p.source,
      active: p.status === 'active',
      updatedAt: p.updated_at.toISOString(),
    };
  }

  private detailOf(p: PersonDetailRow, groupIds: string[], engeller: BlockRow[]): PersonDetail {
    return {
      ...this.item(p),
      email: this.crypto.decryptEmail(p.email_enc),
      groupIds,
      // Sürüm damgası updated_at: ayrı bir sayaç kolonu tutmaya gerek yok.
      version: p.updated_at.toISOString(),
      locked: p.source === 'integration',
      blocks: engeller.map((b) => ({
        channel: b.channel,
        reason: b.reason,
        since: b.created_at.toISOString(),
        until: b.expires_at?.toISOString() ?? null,
      })),
    };
  }
}
