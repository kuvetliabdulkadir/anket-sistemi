// İçe aktarma uçlarının iş kuralları. Sözleşme: frontend/packages/api/src/imports.ts
//
// Modül kendi doğrulamasını yazmaz: satırları senkron çekirdeğine verir (modules/sync),
// kurallar oradan gelir ve elle eklemeyle aynı dosyadan beslenir.
//
// İki aşama var:
//   1. preview — satırlar ham hâliyle people.import_rows'a yazılır, parti state='ready'
//      olur ve kullanıcıya fark planı gösterilir. HİÇBİR kişi kaydı değişmez.
//   2. commit  — plan YENİDEN kurulur (arada veri değişmiş olabilir) ve tek transaction'da
//      uygulanır. Parti state='applied' olur.
//
// Önizleme onaylanmazsa parti 'ready' durumunda kalır. Ham satırlar otomatik
// silinmez; yalnız kişi kalıcı silinince (purge_person) o kişinin satırı boşaltılır.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { IdempotencyService, requestHash } from '../../../common/http/idempotency.js';
import { sha256 } from '../../../common/security/crypto.js';
import { normPhone } from '../../../common/text/phone.js';
import { fold, normRef } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import type { Scope } from '../../auth/lib/scope.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import { PeopleRepository } from '../../people/repositories/people.repository.js';
import { normalizePerson } from '../../people/lib/person-rules.js';
import { buildPlan } from '../../sync/lib/plan.js';
import { SyncApplyService } from '../../sync/services/sync-apply.service.js';
import { SyncRepository, type BatchRow } from '../../sync/repositories/sync.repository.js';
import type { ExistingRow, PlannedRow, SourceRow, SyncLookup } from '../../sync/sync.types.js';
import type { CommitDto, DeactivatePreviewDto, LayoutDto, PreviewDto } from '../dto/import.dto.js';
import type {
  BatchMeta,
  DeactivatePreview,
  ImportHistoryRow,
  ImportLayout,
  ImportReport,
  ImportResult,
  MissingCount,
  PeopleImportPreview,
  RowResult,
} from '../imports.types.js';

const importErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'IMPORT_NOT_FOUND'),
  /** Parti zaten uygulanmış: ikinci kez uygulanamaz (sayaçlar ve geçmiş bozulur). */
  applied: () => new ApiError(HttpStatus.CONFLICT, 'IMPORT_ALREADY_APPLIED'),
  /** Tek seferlik işlem anahtarı gelmedi: çift gönderim koruması kurulamaz. */
  keyRequired: () => new ApiError(HttpStatus.BAD_REQUEST, 'IDEMPOTENCY_KEY_REQUIRED'),
};

@Injectable()
export class ImportsService {
  constructor(
    private readonly repo: SyncRepository,
    private readonly applier: SyncApplyService,
    private readonly people: PeopleRepository,
    private readonly perms: PermissionsService,
    private readonly crypto: PeopleCryptoService,
    private readonly idem: IdempotencyService,
    private readonly audit: AuditService,
  ) {}

  // --- Dosya düzenleri ---

  async layouts(user: SessionUser): Promise<ImportLayout[]> {
    const rows = await this.repo.layouts(user.tenantId);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      headers: (r.headers as string[]) ?? [],
      columns: (r.column_map as Record<string, string>) ?? {},
      values: (r.value_map as Record<string, Record<string, string>>) ?? {},
      by: r.by,
      at: r.at.toISOString(),
    }));
  }

  /** Aynı adlı düzen varsa üstüne yazılır. Düzen kuruma ait: herkes görür ve kullanır. */
  async saveLayout(user: SessionUser, dto: LayoutDto): Promise<ImportLayout> {
    const id = await this.repo.saveLayout(user.tenantId, user.userId, {
      name: dto.name.trim(),
      headers: dto.headers,
      columnMap: dto.columns,
      valueMap: dto.values,
    });

    const hepsi = await this.layouts(user);
    return hepsi.find((l) => l.id === id)!;
  }

  // --- Önizleme ---

  async preview(user: SessionUser, dto: PreviewDto): Promise<PeopleImportPreview> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const satirlar: SourceRow[] = dto.rows;
    const { plan } = await this.planla(user, yetki.scope, satirlar);

    // Dosya parmak izi: istemci hangi biçimde (hex, base64) gönderirse göndersin değerin kendisi özetlenir
    const ozet = sha256(dto.hash);
    // Kendisini bulmasın diye parti YAZILMADAN önce sorulur.
    const oncesi = await this.repo.previousUpload(user.tenantId, ozet);

    const meta: BatchMeta = { kind: 'import', columns: {} };
    const batchId = await this.repo.transaction(async (trx) => {
      const id = await this.repo.insertBatch(trx, {
        tenantId: user.tenantId,
        createdBy: user.userId,
        source: 'excel',
        entity: 'people',
        fileName: dto.fileName,
        contentHash: ozet,
        columnMap: meta,
        errorCt: plan.filter((r) => r.status === 'error').length,
      });

      await this.repo.insertRows(
        trx,
        id,
        satirlar.map((s, i) => ({
          rowNo: s.rowNo,
          raw: s,
          outcome: null,
          errors: plan[i].errors.length > 0 ? plan[i].errors : null,
        })),
      );

      return id;
    });

    return {
      id: batchId,
      counts: this.sayaclar(plan),
      rows: plan.map((r) => this.satir(r)),
      previousUpload: oncesi ? oncesi.toISOString() : null,
    };
  }

  /** Dosyada olmayan kaç kişi var: kapsam seçimi değiştikçe ekran bunu çağırıyor. */
  async missing(
    user: SessionUser,
    batchId: string,
    unitId: string,
    type: string,
  ): Promise<MissingCount> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const { parti, plan } = await this.partiPlani(user, yetki.scope, batchId);
    if (parti.state === 'applied') throw importErrors.applied();

    const eslesenler = plan.map((r) => r.matchId).filter((x): x is string => !!x);
    const eksikler = await this.repo.missing(
      user.tenantId,
      yetki.scope,
      unitId,
      type,
      eslesenler,
    );

    return { count: eksikler.length };
  }

  // --- Uygulama ---

  async commit(
    user: SessionUser,
    batchId: string,
    dto: CommitDto,
    key: string | null,
    ip: string | null,
  ): Promise<ImportResult> {
    if (!key) throw importErrors.keyRequired();

    return this.idem.run(
      user.tenantId,
      key,
      requestHash({ batchId, dto }),
      async (): Promise<ImportResult> => {
        const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
        const { parti, plan, lookup } = await this.partiPlani(user, yetki.scope, batchId);
        if (parti.state === 'applied') throw importErrors.applied();

        const sonuc = await this.applier.apply(
          user,
          yetki.scope,
          {
            batchId,
            fileName: parti.file_name,
            plan,
            lookup,
            body: {
              mode: dto.mode,
              decisions: dto.decisions,
              deactivateMissing: dto.deactivateMissing,
            },
          },
          ip,
        );

        return sonuc;
      },
    );
  }

  // --- Geçmiş ---

  async history(user: SessionUser): Promise<ImportHistoryRow[]> {
    const rows = await this.repo.batches(user.tenantId, 'people');
    return rows.map((b) => ({
      id: b.id,
      at: b.at.toISOString(),
      fileName: b.file_name ?? '',
      // Zamanlanmış entegrasyon çalışmasında başlatan kullanıcı yok.
      by: b.by ?? 'Sistem',
      kind: this.meta(b).kind,
      added: b.added_ct,
      updated: b.updated_ct,
      skipped: b.skipped_ct,
      deactivated: b.deactivated_ct,
      status: b.skipped_ct > 0 || b.error_ct > 0 ? 'partial' : 'done',
    }));
  }

  /** Satır satır sonuç. Metinler burada üretilir; veritabanında kod duruyor. */
  async report(user: SessionUser, batchId: string): Promise<ImportReport> {
    const parti = await this.repo.batchById(user.tenantId, batchId);
    // entity denetimi: birim partisi kişi uçlarından okunamaz (satırların biçimi başka).
    if (!parti || parti.entity !== 'people') throw importErrors.notFound();

    const rows = await this.repo.rowsOfBatch(user.tenantId, batchId);
    return {
      rows: rows.map((r) => ({ rowNo: r.row_no, result: this.sonucMetni(r.outcome, r.errors) })),
    };
  }

  // --- Excel ile pasife alma ---

  /**
   * Pasife alınacakların ön kontrolü. Üç anahtar: sicil / cari kod, telefon, ad + soyad.
   *
   * Ada göre eşleştirme ÖZEL: aynı ada birden fazla kişi uyabilir. O satır pasife
   * ALINMAZ, "ambiguous" listesine düşer — hangisi olduğu belli değilken birini kapatmak
   * yanlış kişiyi kapatmak olur. Dosyada birim kolonu varsa daraltıcı olarak kullanılır.
   */
  async deactivatePreview(user: SessionUser, dto: DeactivatePreviewDto): Promise<DeactivatePreview> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const birimler = await this.repo.units(user.tenantId, yetki.scope);

    // Satırın anahtarı: telefon normalleştirilir, sicil büyük harfe çevrilir, ad sadeleşir.
    const cozulmus = dto.values.map((v) => ({
      rowNo: v.rowNo,
      value: v.value,
      unit: (v.unit ?? '').trim(),
      key:
        dto.key === 'phone'
          ? normPhone(v.value)
          : dto.key === 'name'
            ? fold(v.value) || null
            : normRef(v.value) || null,
    }));

    const anahtarlar = cozulmus.map((c) => c.key).filter((k): k is string => !!k);
    const [byRef, byPhone, byName] = await Promise.all([
      dto.key === 'externalRef' ? this.repo.byRef(user.tenantId, anahtarlar) : new Map(),
      dto.key === 'phone'
        ? this.repo.byPhone(user.tenantId, anahtarlar.map((k) => this.crypto.phoneIndex(k)))
        : new Map(),
      dto.key === 'name'
        ? this.repo.byName(user.tenantId, yetki.scope, anahtarlar)
        : new Map<string, ExistingRow[]>(),
    ]);

    const cikti: DeactivatePreview = {
      id: '',
      toDeactivate: [],
      alreadyInactive: 0,
      notFound: [],
      lockedSource: [],
      duplicateInFile: [],
      ambiguous: [],
    };
    const gorulen = new Set<string>();
    const secilen: { rowNo: number; personId: string }[] = [];

    for (const c of cozulmus) {
      if (!c.key) {
        cikti.notFound.push({ rowNo: c.rowNo, value: c.value });
        continue;
      }
      // Ada göre eşleştirmede daraltıcı birim anahtarın parçasıdır: aynı ad iki ayrı
      // birimde geçiyorsa bu "dosyada tekrar" değildir.
      const tekillik = c.unit ? `${c.key}|${fold(c.unit)}` : c.key;
      if (gorulen.has(tekillik)) {
        cikti.duplicateInFile.push({ rowNo: c.rowNo, value: c.value });
        continue;
      }
      gorulen.add(tekillik);

      // Anahtara uyan kayıtlar. Ada göre eşleştirmede birden fazla olabilir.
      let adaylar: ExistingRow[] =
        dto.key === 'phone'
          ? (byPhone.get(this.crypto.phoneIndex(c.key).toString('hex')) ?? [])
          : dto.key === 'name'
            ? (byName.get(c.key) ?? [])
            : [byRef.get(c.key)].filter((x): x is ExistingRow => !!x);

      // Kapsam dışı kayıt "bulunamadı"dır: var olduğunu söylemek bile bilgi sızdırır.
      adaylar = adaylar.filter((k) => birimler.scope.has(k.unit_id));

      // Birim daraltıcısı: adı ya da kodu yazılabilir.
      if (dto.key === 'name' && c.unit) {
        const aranan = fold(c.unit);
        const daralmis = adaylar.filter(
          (k) => fold(k.unit_name) === aranan || fold(k.unit_code ?? '') === aranan,
        );
        // Daraltıcı hiçbir adayla eşleşmiyorsa yok sayılır: yazım hatası yüzünden
        // "bulunamadı" demek, belirsizliği göstermekten daha kötü.
        if (daralmis.length > 0) adaylar = daralmis;
      }

      if (adaylar.length === 0) {
        cikti.notFound.push({ rowNo: c.rowNo, value: c.value });
        continue;
      }

      const aktifler = adaylar.filter((k) => k.status === 'active');
      if (aktifler.length === 0) {
        // Hepsi pasif: iş yok.
        cikti.alreadyInactive += 1;
        continue;
      }
      if (aktifler.length > 1) {
        cikti.ambiguous.push({
          rowNo: c.rowNo,
          value: c.value,
          matches: aktifler.map((k) => ({
            name: `${k.first_name} ${k.last_name}`,
            unit: k.unit_name,
          })),
        });
        continue;
      }

      const kayit = aktifler[0]!;
      const ad = `${kayit.first_name} ${kayit.last_name}`;
      if (kayit.source === 'integration') {
        cikti.lockedSource.push({ rowNo: c.rowNo, name: ad });
        continue;
      }
      cikti.toDeactivate.push({ rowNo: c.rowNo, name: ad, unit: kayit.unit_name });
      secilen.push({ rowNo: c.rowNo, personId: kayit.id });
    }

    const meta: BatchMeta = { kind: 'deactivate', key: dto.key };
    cikti.id = await this.repo.transaction(async (trx) => {
      const id = await this.repo.insertBatch(trx, {
        tenantId: user.tenantId,
        createdBy: user.userId,
        source: 'excel',
        entity: 'people',
        fileName: dto.fileName,
        contentHash: null,
        columnMap: meta,
        errorCt: cikti.notFound.length + cikti.ambiguous.length,
      });

      await this.repo.insertRows(
        trx,
        id,
        secilen.map((s) => ({ rowNo: s.rowNo, raw: s, outcome: null, errors: null })),
      );

      return id;
    });

    return cikti;
  }

  async deactivateCommit(
    user: SessionUser,
    batchId: string,
    key: string | null,
    ip: string | null,
  ): Promise<{ deactivated: number }> {
    if (!key) throw importErrors.keyRequired();

    return this.idem.run(user.tenantId, key, requestHash({ batchId }), async () => {
      const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
      const parti = await this.repo.batchById(user.tenantId, batchId);
      if (!parti || parti.entity !== 'people' || this.meta(parti).kind !== 'deactivate')
        throw importErrors.notFound();
      if (parti.state === 'applied') throw importErrors.applied();

      const satirlar = await this.repo.rawRowsOfBatch(user.tenantId, batchId);
      // Kişi -> satır numarası: sonucu doğru satıra yazabilmek için.
      const satirNo = new Map<string, number>();
      for (const s of satirlar) {
        const ham = s.raw as { personId?: string };
        if (ham.personId) satirNo.set(ham.personId, s.row_no);
      }
      const kimlikler = [...satirNo.keys()];

      const kisiler = await this.people.findManyByIds(user.tenantId, kimlikler, yetki.scope);
      const an = new Date();
      let sayi = 0;

      await this.repo.transaction(async (trx) => {
        // Hepsi başta, ID sırasıyla kilitlenir (gönderimle aynı sıra: kilitlenme olmaz)
        await this.people.lockPeople(trx, kisiler.map((k) => k.id));
        for (const k of kisiler) {
          // Önizlemeden beri durum değişmiş olabilir: zaten pasif ya da kilitli olan atlanır.
          if (k.status !== 'active' || k.source === 'integration') continue;

          await this.people.lockPerson(trx, k.id);
          await this.people.setStatus(trx, k.id, false);
          await this.people.closeAssignment(trx, k.id, an);
          await this.people.appendHistory(trx, {
            personId: k.id,
            field: 'status',
            oldValue: 'active',
            newValue: 'passive',
            reason: `Excel ile pasife alma (${parti.file_name ?? '—'})`,
            changedBy: user.userId,
          });
          await this.repo.setRowOutcome(trx, batchId, satirNo.get(k.id)!, 'deactivate', k.id);
          sayi += 1;
        }

        await this.repo.finishBatch(trx, batchId, {
          added: 0,
          updated: 0,
          skipped: kimlikler.length - sayi,
          deactivated: sayi,
          errors: 0,
          state: 'applied',
        });

        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'person.bulkDeactivate',
          subjectType: 'import_batch',
          subjectId: batchId,
          meta: { fileName: parti.file_name, deactivated: sayi },
          ip,
        });
      });

      return { deactivated: sayi };
    });
  }

  // --- Ortak yardımcılar ---

  /** Satırlar için okumaları toplu yapar ve planı kurar. */
  private async planla(
    user: SessionUser,
    scope: Scope,
    satirlar: readonly SourceRow[],
  ): Promise<{ plan: PlannedRow[]; lookup: SyncLookup }> {
    const refler: string[] = [];
    const bidxler: Buffer[] = [];
    const adlar: { unitId: string; folded: string }[] = [];

    for (const s of satirlar) {
      const n = normalizePerson(s);
      if (n.ref) refler.push(n.ref);
      if (n.phone) bidxler.push(this.crypto.phoneIndex(n.phone));
      if (s.unit) adlar.push({ unitId: s.unit, folded: fold(`${n.first} ${n.last}`) });
    }

    const lookup = await this.repo.loadLookup(
      user.tenantId,
      scope,
      satirlar,
      [...new Set(refler)],
      bidxler,
      adlar,
    );

    const { rows } = buildPlan([...satirlar], lookup, (p) => this.crypto.phoneIndex(p));
    return { plan: rows, lookup };
  }

  /** Partinin kayıtlı satırlarından planı TAZE kurar. */
  private async partiPlani(
    user: SessionUser,
    scope: Scope,
    batchId: string,
  ): Promise<{ parti: BatchRow; plan: PlannedRow[]; lookup: SyncLookup }> {
    const parti = await this.repo.batchById(user.tenantId, batchId);
    if (!parti || parti.entity !== 'people' || this.meta(parti).kind !== 'import')
      throw importErrors.notFound();

    const satirlar = (await this.repo.rawRowsOfBatch(user.tenantId, batchId)).map(
      (r) => r.raw as SourceRow,
    );
    const { plan, lookup } = await this.planla(user, scope, satirlar);
    return { parti, plan, lookup };
  }

  /** Ekrana giden satır: planın iç alanları (matchId, write) dışarıya verilmez. */
  private satir(r: PlannedRow): RowResult {
    return {
      rowNo: r.rowNo,
      status: r.status,
      name: r.name,
      errors: r.errors,
      warnings: r.warnings,
      candidates: r.candidates,
    };
  }

  private sayaclar(plan: PlannedRow[]): PeopleImportPreview['counts'] {
    const uyarili = (r: PlannedRow) =>
      (r.status === 'new' || r.status === 'update') && r.warnings.length > 0;
    return {
      valid: plan.filter((r) => (r.status === 'new' || r.status === 'update') && !uyarili(r)).length,
      warning: plan.filter(uyarili).length,
      error: plan.filter((r) => r.status === 'error').length,
      unchanged: plan.filter((r) => r.status === 'unchanged').length,
      duplicate: plan.filter((r) => r.status === 'duplicate').length,
    };
  }

  /** import_batches.column_map içinde taşınan iş türü. Eski partide alan yoksa 'import'. */
  private meta(b: BatchRow): BatchMeta {
    const m = b.column_map as BatchMeta | null;
    return m && (m.kind === 'import' || m.kind === 'deactivate') ? m : { kind: 'import' };
  }

  private sonucMetni(outcome: string | null, errors: unknown): string {
    const sebep = (errors as { reason?: string } | null)?.reason;
    const mesajlar = Array.isArray(errors)
      ? (errors as { message: string }[]).map((e) => e.message).join('; ')
      : '';

    switch (outcome) {
      case 'add':
        return 'Eklendi';
      case 'update':
        return 'Güncellendi';
      case 'deactivate':
        return 'Pasife alındı';
      case 'error':
        return `Hata: ${mesajlar || 'satır geçersiz'}`;
      case 'skip':
        return sebep ? `Atlandı: ${sebep}` : 'Değişmedi';
      default:
        // Parti uygulanmadıysa satırın sonucu henüz yok.
        return 'Bekliyor';
    }
  }
}
