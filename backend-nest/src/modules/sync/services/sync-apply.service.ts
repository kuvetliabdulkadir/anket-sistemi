// Senkron çekirdeğinin yazma adımı: onaylanan planı veritabanına uygular.
//
// Akış: kaynak -> eşle -> doğrula -> fark planı -> UYGULA
//                                                   ^ burası
//
// Üç kural:
//   1. TEK transaction. 500 satır ya tamamen yazılır ya hiçbiri — yarım aktarım yok.
//   2. Kişi tablosuna dokunan SQL burada tekrarlanmaz; people.repository kullanılır.
//      Böylece elle ekleme ile içe aktarma aynı kolonları aynı biçimde yazar.
//   3. Denetim günlüğüne TEK kayıt yazılır (person.import + sayaçlar). 500 satır için
//      500 denetim satırı zinciri şişirir, bilgi de katmaz; satır bazında iz
//      people.import_rows tablosunda duruyor.
//
// Plan, uygulama anında YENİDEN kurulur (önizlemeden beri biri aynı numarayı almış
// olabilir). Bu yüzden kullanıcının gördüğü durum ile uygulanan durum ayrışabilir:
// ayrışan satır ne olduğunu söyleyerek atlanır, sessizce yazılmaz.
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { DB } from '../../../db/types.generated.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { Scope } from '../../auth/lib/scope.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import { PeopleRepository } from '../../people/repositories/people.repository.js';
import { PersonRolesRepository } from '../../person-roles/repositories/person-roles.repository.js';
import { phoneWrite } from '../../people/lib/person-rules.js';
import type { PersonType } from '../../people/people.types.js';
import { SyncRepository } from '../repositories/sync.repository.js';
import type { ExistingRow, PlannedRow, RowWrite, SyncLookup } from '../sync.types.js';

/** "Olası tekrar" satırında kullanıcının kararı. */
export type DupDecision = 'update' | 'new' | 'skip';

/** Uygulama isteğinin gövdesi (sözleşmedeki ImportCommit). */
export interface CommitInput {
  /** upsert = eşleşenleri güncelle, onlyNew = yalnız yeni kayıt aç. */
  mode: 'upsert' | 'onlyNew';
  decisions: Record<number, { action: DupDecision; targetId?: string }>;
  /** Dolu geldiyse "gelen listede olmayanları pasife al" onaylanmış demektir. */
  deactivateMissing: { unitId: string; type: PersonType | '' } | null;
}

/** Uygulama sonucu (sözleşmedeki ImportResult). */
export interface ApplyResult {
  id: string;
  added: number;
  updated: number;
  unchanged: number;
  skipped: number;
  deactivated: number;
  skippedRows: { rowNo: number; reason: string }[];
}

/** Uygulamaya giren hazır malzeme: taze plan + o planın okumaları. */
export interface ApplyInput {
  batchId: string;
  fileName: string | null;
  plan: PlannedRow[];
  lookup: SyncLookup;
  body: CommitInput;
  /** Verilmezse 'excel'. 'integration': şirket sisteminden çekme; kişiler o kaynağa bağlanır. */
  kaynak?: 'excel' | 'integration';
}

const syncErrors = {
  /** Aynı numara/sicil arada başkasına geçmiş: tek transaction olduğu için hiçbir şey yazılmaz. */
  conflict: () => new ApiError(HttpStatus.CONFLICT, 'IMPORT_CONFLICT'),
};

@Injectable()
export class SyncApplyService {
  constructor(
    private readonly repo: SyncRepository,
    private readonly people: PeopleRepository,
    private readonly crypto: PeopleCryptoService,
    private readonly audit: AuditService,
    private readonly roles: PersonRolesRepository,
  ) {}

  /**
   * Planı uygular ve sayaçları döner. Çağıran (imports modülü) bunu idempotency
   * sarmalayıcısının içinde çağırır: aynı istek iki kez gelirse iş tekrarlanmaz.
   */
  async apply(
    user: SessionUser,
    scope: Scope,
    girdi: ApplyInput,
    ip: string | null,
  ): Promise<ApplyResult> {
    const { batchId, fileName, plan, lookup, body } = girdi;
    const kaynak = girdi.kaynak ?? 'excel';
    const kayitlar = this.byId(lookup);
    // "Olası tekrar" satırında kullanıcı "bu aynı kişi" derse hedef kayıt gerekir; o kayıt
    // tanımı gereği ne sicille ne telefonla eşleşmiştir, yani yukarıdaki haritalarda YOKTUR
    // (aynı adlı aday olarak bulunmuştur) ve eskiden satır sessizce atlanıyordu.
    // Yalnız O SATIRIN adayları okunur: gövdeyle kapsam dışı bir kimlik gönderilemesin.
    const hedefIds = plan.flatMap((r) => {
      if (r.status !== 'duplicate') return [];
      const karar = body.decisions[r.rowNo];
      if (!karar || karar.action !== 'update') return [];
      const id = karar.targetId ?? r.candidates[0]?.id;
      return id && r.candidates.some((c) => c.id === id) ? [id] : [];
    });
    if (hedefIds.length > 0) {
      for (const r of await this.repo.byIds(user.tenantId, hedefIds)) {
        kayitlar.set(r.id, r);
      }
    }
    const gerekce =
      kaynak === 'integration'
        ? 'Şirket sistemi senkronu'
        : `Excel içe aktarma${fileName ? ` (${fileName})` : ''}`;

    const sonuc: ApplyResult = {
      id: batchId,
      added: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      deactivated: 0,
      skippedRows: [],
    };
    // Dosyada eşleşen kişiler ("listede olmayan" hesabı bunların dışındakilere bakar) ve
    // güncellenecek olanlar döngüden ÖNCE bulunur: hepsi başta ID sırasıyla kilitlensin.
    const { eslesenIds, guncellenecek } = this.eslesenler(plan, body, kayitlar);

    try {
      await this.repo.transaction(async (trx) => {
        // "Listede olmayanlar" da başta bulunur. Sorgu transaction dışından okuduğu için
        // döngünün yazdıkları zaten görünmezdi: sonuç döngüden sonra sormakla aynı.
        const eksikler = body.deactivateMissing
          ? await this.repo.missing(
              user.tenantId,
              scope,
              body.deactivateMissing.unitId,
              body.deactivateMissing.type,
              eslesenIds,
              kaynak === 'integration',
            )
          : [];
        // Güncellenecek ve pasife alınacak herkes tek sorguda, ID sırasıyla kilitlenir.
        // Gönderim de alıcıları ID sırasıyla kilitler; dosya sırasıyla tek tek kilitlemek
        // iki işlemi çapraz bekletip kilitlenmeye (deadlock) yol açıyordu.
        await this.people.lockPeople(trx, [...guncellenecek, ...eksikler.map((k) => k.id)]);

        const gruplar = new Map<string, string | null>(); // grup adı -> kimlik (tek kez sorulsun)

        for (const satir of plan) {
          const atla = async (reason: string): Promise<void> => {
            sonuc.skipped += 1;
            sonuc.skippedRows.push({ rowNo: satir.rowNo, reason });
            await this.repo.setRowOutcome(trx, batchId, satir.rowNo, 'skip', null, { reason });
          };

          // --- Hatalı satır: ön kontrolde ya da şimdi yeniden planlarken ---
          if (satir.status === 'error' || !satir.write) {
            sonuc.skipped += 1;
            sonuc.skippedRows.push({
              rowNo: satir.rowNo,
              reason: satir.errors.map((e) => e.message).join('; ') || 'Satır geçersiz',
            });
            await this.repo.setRowOutcome(trx, batchId, satir.rowNo, 'error', null, satir.errors);
            continue;
          }

          let personId: string | null = null;
          let outcome: 'add' | 'update' | 'skip' = 'skip';

          if (satir.status === 'unchanged') {
            sonuc.unchanged += 1;
            personId = satir.matchId;
            outcome = 'skip'; // şemadaki "skip" = dokunulmadı
          } else if (satir.status === 'duplicate') {
            const karar = body.decisions[satir.rowNo];
            // Karar verilmemiş olası tekrar yazılmaz: sistem tahminle kayıt açmaz.
            if (!karar || karar.action === 'skip') {
              await atla('Olası tekrar: atla seçildi');
              continue;
            }
            if (karar.action === 'update') {
              const hedefId = karar.targetId ?? satir.candidates[0]?.id;
              const hedef = hedefId ? kayitlar.get(hedefId) : undefined;
              if (!hedef) {
                await atla('Güncellenecek kayıt bulunamadı');
                continue;
              }
              await this.guncelle(trx, user, hedef, satir.write, gerekce, lookup);
              if (kaynak === 'integration') await this.repo.markIntegration(trx, hedef.id);
              personId = hedef.id;
              outcome = 'update';
              sonuc.updated += 1;
            } else {
              personId = await this.ekle(trx, user, satir.write, gerekce, kaynak);
              outcome = 'add';
              sonuc.added += 1;
            }
          } else if (satir.status === 'update') {
            if (body.mode === 'onlyNew') {
              await atla('Yalnız yeni ekle seçildi; mevcut kayıt güncellenmedi');
              continue;
            }
            const eslesen = satir.matchId ? kayitlar.get(satir.matchId) : undefined;
            if (!eslesen) {
              await atla('Güncellenecek kayıt bulunamadı');
              continue;
            }
            await this.guncelle(trx, user, eslesen, satir.write, gerekce, lookup);
            if (kaynak === 'integration') await this.repo.markIntegration(trx, eslesen.id);
            personId = eslesen.id;
            outcome = 'update';
            sonuc.updated += 1;
          } else {
            personId = await this.ekle(trx, user, satir.write, gerekce, kaynak);
            outcome = 'add';
            sonuc.added += 1;
          }

          // --- Dosyadaki grup adı: statik ve aktif gruba üyelik ---
          if (personId && satir.write.group) {
            const ad = satir.write.group;
            if (!gruplar.has(ad)) {
              gruplar.set(ad, await this.repo.staticGroupByName(user.tenantId, ad));
            }
            const grupId = gruplar.get(ad);
            if (grupId) await this.people.addToGroup(trx, grupId, personId);
          }

          await this.repo.setRowOutcome(trx, batchId, satir.rowNo, outcome, personId);
        }

        // --- Gelen listede olmayanlar: yalnız kullanıcı onayladıysa ---
        if (body.deactivateMissing) {
          for (const k of eksikler) {
            await this.people.lockPerson(trx, k.id);
            await this.people.setStatus(trx, k.id, false);
            await this.people.closeAssignment(trx, k.id, new Date());
            await this.people.appendHistory(trx, {
              personId: k.id,
              field: 'status',
              oldValue: 'active',
              newValue: 'passive',
              reason: `${gerekce}: ${kaynak === 'integration' ? 'kaynak listede yok' : 'dosyada yok'}`,
              changedBy: user.userId,
            });
          }
          sonuc.deactivated = eksikler.length;

          // Satır numarası dosyadakilerle çakışmasın diye en büyüğünün ardından devam eder.
          const sonSatir = plan.reduce((m, r) => Math.max(m, r.rowNo), 0);
          await this.repo.insertDeactivateRows(trx, batchId, eksikler, sonSatir + 1);
        }

        await this.repo.finishBatch(trx, batchId, {
          added: sonuc.added,
          updated: sonuc.updated,
          skipped: sonuc.skipped,
          deactivated: sonuc.deactivated,
          errors: plan.filter((r) => r.status === 'error').length,
          state: 'applied',
        });

        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'person.import',
          subjectType: 'import_batch',
          subjectId: batchId,
          meta: {
            fileName,
            added: sonuc.added,
            updated: sonuc.updated,
            unchanged: sonuc.unchanged,
            skipped: sonuc.skipped,
            deactivated: sonuc.deactivated,
            mode: body.mode,
            source: kaynak,
          },
          ip,
        });
      });
    } catch (err) {
      const pg = err as { code?: string; constraint?: string };
      // Önizlemeden beri numara/sicil başkasına geçmiş olabilir. Tek transaction olduğu
      // için hiçbir şey yazılmadı; kullanıcı yeniden önizleme alıp devam eder.
      if (
        pg?.code === '23505' &&
        (pg.constraint === 'persons_phone_uq' || pg.constraint === 'persons_extref_uq')
      ) {
        throw syncErrors.conflict();
      }
      throw err;
    }

    return sonuc;
  }

  /** Yeni kişi. source = 'excel' (dosyadan) ya da 'integration' (şirket sisteminden). */
  private async ekle(
    trx: Kysely<DB>,
    user: SessionUser,
    yaz: RowWrite,
    gerekce: string,
    kaynak: 'excel' | 'integration' = 'excel',
  ): Promise<string> {
    const id = await this.people.insertPerson(
      trx,
      user.tenantId,
      {
        firstName: yaz.firstName,
        lastName: yaz.lastName,
        unitId: yaz.unitId,
        email: this.crypto.emailWrite(yaz.email),
        externalRef: yaz.externalRef,
        // İzin kolonu yoksa ya da boşsa elle eklemenin varsayılanı (SMS açık, WhatsApp kapalı, e-posta açık).
        smsOk: yaz.smsOk ?? true,
        waOk: yaz.waOk ?? true, // 28 Kasım: üç izin de varsayılan açık
        emailOk: yaz.emailOk ?? true,
        phone: phoneWrite(this.crypto, yaz.phone!),
      },
      kaynak,
    );

    // Dosyadan gelen kişi de rolsüz kalmamalı: türünün rolüyle açılır. Dosyadaki rolün
    // VAR OLAN rollere eklenmesi (güncelleme yolu) planın 6. adımında.
    const rol = await this.roles.byCodes(user.tenantId, [yaz.type]);
    await this.roles.setPersonRoles(
      trx,
      id,
      rol.map((r) => r.id),
    );

    await this.people.moveAssignment(trx, id, yaz.unitId, new Date());
    await this.people.appendHistory(trx, {
      personId: id,
      field: 'created',
      oldValue: null,
      newValue: null,
      reason: gerekce,
      changedBy: user.userId,
    });

    return id;
  }

  /**
   * Var olan kişi. Dosyada olmayan ya da boş alanlar (izinler, e-posta) KORUNUR: Excel yüklemek kullanıcının elle yaptığı ayarları silmez.
   */
  private async guncelle(
    trx: Kysely<DB>,
    user: SessionUser,
    eslesen: ExistingRow,
    yaz: RowWrite,
    gerekce: string,
    lookup: SyncLookup,
  ): Promise<void> {
    await this.people.lockPerson(trx, eslesen.id);

    const telefon = phoneWrite(this.crypto, yaz.phone!);
    // Dosyada e-posta yoksa var olan dokunulmadan kalır (undefined)
    const eposta = yaz.email ? this.crypto.emailWrite(yaz.email) : undefined;

    await this.people.updatePerson(trx, eslesen.id, {
      firstName: yaz.firstName,
      lastName: yaz.lastName,
      unitId: yaz.unitId,
      email: eposta,
      // Sicil dosyada boşsa var olan kod silinmez.
      externalRef: yaz.externalRef ?? eslesen.external_ref,
      smsOk: yaz.smsOk ?? eslesen.sms_ok,
      waOk: yaz.waOk ?? eslesen.wa_ok,
      emailOk: yaz.emailOk ?? eslesen.email_ok,
      phone: telefon,
    });

    // Dosyadaki rol EKLENİR, var olanlar silinmez. Bu planın 2. riski: eşleşen kişinin
    // rollerini dosyadan gelen tek değerle ezen bir kod yolu veri kaybı olurdu.
    const mevcutRoller = await this.roles.personCodes(user.tenantId, eslesen.id);
    if (!mevcutRoller.includes(yaz.type)) {
      const hepsi = await this.roles.byCodes(user.tenantId, [...mevcutRoller, yaz.type]);
      await this.roles.setPersonRoles(
        trx,
        eslesen.id,
        hepsi.map((r) => r.id),
      );
    }

    // Geçmiş: hangi alan değiştiyse o satır. personChanges yerine burada tek tek
    // yazılıyor çünkü karşılaştırma zaten planda yapıldı ve kaynağı dosya.
    const an = new Date();
    if (eslesen.unit_id !== yaz.unitId) {
      await this.people.moveAssignment(trx, eslesen.id, yaz.unitId, an);
      await this.people.appendHistory(trx, {
        personId: eslesen.id,
        field: 'unit',
        oldValue: eslesen.unit_name,
        newValue: lookup.units.get(yaz.unitId)?.name ?? null,
        reason: gerekce,
        changedBy: user.userId,
      });
    }
    // Ad ve soyad AYRI satır: geçmiş ekranı alan adlarını ("Ad", "Soyad") bu kodlardan
    // çeviriyor, elle düzenleme de böyle yazıyor.
    for (const alan of [
      { field: 'first_name', from: eslesen.first_name, to: yaz.firstName },
      { field: 'last_name', from: eslesen.last_name, to: yaz.lastName },
    ]) {
      if (alan.from === alan.to) continue;
      await this.people.appendHistory(trx, {
        personId: eslesen.id,
        field: alan.field,
        oldValue: alan.from,
        newValue: alan.to,
        reason: gerekce,
        changedBy: user.userId,
      });
    }
    if (!eslesen.phone_bidx || !telefon.bidx.equals(eslesen.phone_bidx)) {
      await this.people.appendHistory(trx, {
        personId: eslesen.id,
        field: 'phone',
        oldValue: eslesen.phone_last4 ? `•••• ${eslesen.phone_last4}` : null,
        newValue: `•••• ${telefon.last4}`,
        reason: gerekce,
        changedBy: user.userId,
      });
    }
    if (eslesen.status === 'passive') {
      await this.people.setStatus(trx, eslesen.id, true);
      await this.people.appendHistory(trx, {
        personId: eslesen.id,
        field: 'status',
        oldValue: 'passive',
        newValue: 'active',
        reason: gerekce,
        changedBy: user.userId,
      });
    }
  }

  /** Eşleşme haritalarını kimlik -> kayıt biçimine çevirir (karar satırları için). */
  /**
   * Döngüyle aynı dallar: hangi var olan kişiler dosyada eşleşti (değişmeyenler dahil) ve
   * hangileri güncellenecek. Döngüden önce hesaplanır ki kilitler başta alınabilsin.
   */
  private eslesenler(
    plan: readonly PlannedRow[],
    body: CommitInput,
    kayitlar: ReadonlyMap<string, ExistingRow>,
  ): { eslesenIds: string[]; guncellenecek: string[] } {
    const eslesenIds: string[] = [];
    const guncellenecek: string[] = [];
    for (const satir of plan) {
      if (satir.status === 'error' || !satir.write) continue;
      if (satir.status === 'unchanged') {
        if (satir.matchId) eslesenIds.push(satir.matchId);
      } else if (satir.status === 'duplicate') {
        const karar = body.decisions[satir.rowNo];
        if (karar?.action !== 'update') continue;
        const hedefId = karar.targetId ?? satir.candidates[0]?.id;
        if (hedefId && kayitlar.has(hedefId)) {
          eslesenIds.push(hedefId);
          guncellenecek.push(hedefId);
        }
      } else if (satir.status === 'update' && body.mode !== 'onlyNew') {
        if (satir.matchId && kayitlar.has(satir.matchId)) {
          eslesenIds.push(satir.matchId);
          guncellenecek.push(satir.matchId);
        }
      }
    }
    return { eslesenIds, guncellenecek };
  }

  private byId(lookup: SyncLookup): Map<string, ExistingRow> {
    const map = new Map<string, ExistingRow>();
    for (const r of lookup.byRef.values()) map.set(r.id, r);
    for (const dizi of lookup.byPhone.values()) {
      for (const r of dizi) map.set(r.id, r);
    }
    return map;
  }
}
