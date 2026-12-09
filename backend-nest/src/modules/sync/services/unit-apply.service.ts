// Birim senkronunun yazma adımı: onaylanan planı veritabanına uygular.
//
// Akış: kaynak -> eşle -> doğrula -> fark planı -> UYGULA
//                                                   ^ burası
//
// Kişi tarafıyla aynı üç kural geçerli:
//   1. TEK transaction — ağaç ya tamamen kurulur ya hiç.
//   2. Birim tablosuna dokunan SQL burada tekrarlanmaz; units.repository kullanılır,
//      böylece elle ekleme ile aktarım aynı kolonları aynı biçimde yazar (path/depth
//      hesabı tek yerde kalır).
//   3. Denetim günlüğüne tek kayıt (unit.import + sayaçlar); satır bazında iz
//      people.import_rows tablosunda durur.
//
// Satır izinde birim kimliği TUTULMAZ: import_rows.person_id yalnız kişilere bakan bir
// yabancı anahtar, birim kimliği yazılamaz. Rapor ucu zaten yalnız satır numarası ve
// sonuç metnini gösteriyor; bağlantı gerekirse tabloya genel bir subject_id eklenir.
//
// Ağaca özel tek fark: satırlar KÖKTEN YAPRAĞA doğru yazılır. Üstü dosyadaki başka bir
// satır olan birimin kimliği, üstü yazılmadan bilinemez.
import { Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import type { DB } from '../../../db/types.generated.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { UnitsRepository } from '../../units/repositories/units.repository.js';
import { SyncRepository } from '../repositories/sync.repository.js';
import type { PlannedUnitRow } from '../unit-sync.types.js';

/** Uygulama sonucu (sözleşmedeki UnitImportResult). */
export interface UnitApplyResult {
  id: string;
  created: number;
  updated: number;
  moved: number;
  skipped: number;
  deactivated: number;
  /** Atlanan satırlar: plan uygulama anında yeniden kurulduğu için ayrışabilir. */
  skippedRows: { rowNo: number; reason: string }[];
}

@Injectable()
export class UnitApplyService {
  constructor(
    private readonly sync: SyncRepository,
    private readonly units: UnitsRepository,
    private readonly audit: AuditService,
  ) {}

  /**
   * Planı uygular. `batchId` önizlemede açılan partidir; satır sonuçları ona yazılır.
   */
  async apply(
    trx: Kysely<DB>,
    user: SessionUser,
    batchId: string,
    rows: PlannedUnitRow[],
    ip: string | null,
    /** 'integration': şirket sisteminden çekme; birimler o kaynağa bağlanır. */
    kaynak: 'excel' | 'integration' = 'excel',
  ): Promise<Omit<UnitApplyResult, 'id'>> {
    let created = 0;
    let updated = 0;
    let moved = 0;
    let skipped = 0;
    const skippedRows: { rowNo: number; reason: string }[] = [];

    // Satır numarası -> yazılan birimin kimliği. Üstü dosyada olan satırlar buradan bakar.
    const yazilan = new Map<number, string>();

    for (const satir of this.koktenYapraga(rows)) {
      if (satir.status === 'error' || satir.status === 'duplicate' || !satir.write) {
        skipped += 1;
        await this.sync.setRowOutcome(trx, batchId, satir.rowNo, 'skipped', null);
        continue;
      }
      if (satir.status === 'unchanged') {
        // Yazılacak bir şey yok ama kimliği kaydedilir: üstü BU satır olan satırlar
        // buradan bakıyor, yoksa "üst birim yazılamadı" diye atlanırlardı.
        if (satir.matchId) yazilan.set(satir.rowNo, satir.matchId);
        await this.sync.setRowOutcome(trx, batchId, satir.rowNo, 'unchanged', null);
        continue;
      }

      const w = satir.write;

      // Üst kimliği: ya doğrudan verilmiş ya da dosyadaki üst satır bu turda yazılmış.
      const ustId = w.parentId ?? (w.parentRowNo !== null ? yazilan.get(w.parentRowNo) : undefined);
      if (!ustId) {
        skipped += 1;
        skippedRows.push({ rowNo: satir.rowNo, reason: 'Üst birim yazılamadı' });
        await this.sync.setRowOutcome(trx, batchId, satir.rowNo, 'skipped', null);
        continue;
      }

      const ust = await this.units.findByIdInTrx(trx, user.tenantId, ustId);
      if (!ust) {
        skipped += 1;
        skippedRows.push({ rowNo: satir.rowNo, reason: 'Üst birim bulunamadı' });
        await this.sync.setRowOutcome(trx, batchId, satir.rowNo, 'skipped', null);
        continue;
      }

      if (satir.matchId) {
        // Güncelleme: alanlar her zaman, üst birim yalnız değiştiyse (taşıma ayrı iş).
        const mevcut = await this.units.findByIdInTrx(trx, user.tenantId, satir.matchId);
        if (!mevcut) {
          skipped += 1;
          skippedRows.push({ rowNo: satir.rowNo, reason: 'Birim bu arada silinmiş' });
          await this.sync.setRowOutcome(trx, batchId, satir.rowNo, 'skipped', null);
          continue;
        }

        await this.units.updateUnit(trx, satir.matchId, {
          typeId: w.typeId || mevcut.type_id,
          name: w.name,
          code: w.code,
          address: w.address,
          city: w.city,
          contact: w.contact,
        });

        // Pasif birim dosyada geçiyorsa yeniden açılır: kurum onu kullanıyor demektir.
        if (mevcut.status === 'passive') await this.units.setStatus(trx, satir.matchId, true);

        if (mevcut.parent_id !== ust.id && mevcut.depth > 0) {
          await this.units.moveSubtree(trx, {
            tenantId: user.tenantId,
            id: satir.matchId,
            oldPath: mevcut.path,
            newParentId: ust.id,
            newParentPath: ust.path,
          });
          moved += 1;
        }

        if (kaynak === 'integration') await this.units.setSource(trx, satir.matchId, 'integration');
        updated += 1;
        yazilan.set(satir.rowNo, satir.matchId);
        await this.sync.setRowOutcome(trx, batchId, satir.rowNo, 'updated', null);
        continue;
      }

      const { id } = await this.units.insertUnit(trx, {
        tenantId: user.tenantId,
        parentId: ust.id,
        parentPath: ust.path,
        typeId: w.typeId,
        name: w.name,
        code: w.code,
        address: w.address,
        city: w.city,
        contact: w.contact,
      });
      await this.units.setSource(trx, id, kaynak);

      created += 1;
      yazilan.set(satir.rowNo, id);
      await this.sync.setRowOutcome(trx, batchId, satir.rowNo, 'created', null);
    }

    await this.audit.append(trx, {
      tenantId: user.tenantId,
      actorId: user.userId,
      action: 'unit.import',
      subjectType: 'importBatch',
      subjectId: batchId,
      meta: {
        created: String(created),
        updated: String(updated),
        moved: String(moved),
        skipped: String(skipped),
      },
      ip,
    });

    return { created, updated, moved, skipped, deactivated: 0, skippedRows };
  }

  /**
   * Dosyada olmayan birimleri pasife alır. KURAL: içinde aktif kişi ya da aktif alt
   * birim olan birim KAPATILMAZ, atlanır ve sebebiyle raporlanır — bir birimi kapatmak
   * oradaki kişileri birimsiz bırakmak demektir. Kök birim hiç kapatılmaz.
   *
   * Ağacın altından yukarı gidilir: önce yapraklar kapanır, böylece üstü de boşalır ve
   * aynı çalışmada kapanabilir.
   */
  async deactivateMissing(
    trx: Kysely<DB>,
    user: SessionUser,
    batchId: string,
    adaylar: { id: string; name: string; depth: number }[],
    ip: string | null,
  ): Promise<{ deactivated: number; skippedRows: { rowNo: number; reason: string }[] }> {
    let deactivated = 0;
    const atlanan: { rowNo: number; reason: string }[] = [];

    // Derinden yüzeye: yaprak önce.
    const sirali = [...adaylar].sort((a, b) => b.depth - a.depth);

    for (const aday of sirali) {
      const birim = await this.units.findByIdInTrx(trx, user.tenantId, aday.id);
      if (!birim || birim.status === 'passive') continue;
      // İkinci savunma hattı: aday listesi zaten kökü hiç vermiyor (missingUnits
      // depth > 0 süzüyor). Yine de kökün kapanması onarılamaz bir hata olurdu.
      if (birim.depth === 0) {
        atlanan.push({ rowNo: 0, reason: `${aday.name}: kök birim kapatılamaz` });
        continue;
      }

      const dolu = await this.units.blockers(trx, user.tenantId, aday.id);
      if (dolu.people > 0 || dolu.children > 0) {
        atlanan.push({
          rowNo: 0,
          reason: `${aday.name}: ${dolu.people} kişi, ${dolu.children} alt birim var`,
        });
        continue;
      }

      await this.units.setStatus(trx, aday.id, false);
      deactivated += 1;
    }

    await this.audit.append(trx, {
      tenantId: user.tenantId,
      actorId: user.userId,
      action: 'unit.bulkDeactivate',
      subjectType: 'importBatch',
      subjectId: batchId,
      meta: { deactivated: String(deactivated), skipped: String(atlanan.length) },
      ip,
    });

    return { deactivated, skippedRows: atlanan };
  }

  /**
   * Satırları yazma sırasına dizer: üstü dosyada olan satır, üstünden SONRA gelir.
   * Döngü planda ayıklandığı için burada takılma olmaz; yine de çözülemeyen satır
   * kalırsa sona bırakılır ve uygulama sırasında "üst yazılamadı" diye atlanır.
   */
  private koktenYapraga(rows: PlannedUnitRow[]): PlannedUnitRow[] {
    const kalan = new Map(rows.map((r) => [r.rowNo, r]));
    const sirali: PlannedUnitRow[] = [];
    const yazildi = new Set<number>();

    let ilerleme = true;
    while (kalan.size > 0 && ilerleme) {
      ilerleme = false;
      // Kopya üzerinde dönülür: döngü içinde `kalan`dan silme yapılıyor.
      const tur = Array.from(kalan.values());
      for (const satir of tur) {
        const bekliyor = satir.write?.parentRowNo ?? null;
        if (bekliyor !== null && !yazildi.has(bekliyor) && kalan.has(bekliyor)) continue;

        sirali.push(satir);
        yazildi.add(satir.rowNo);
        kalan.delete(satir.rowNo);
        ilerleme = true;
      }
    }

    // Çözülemeyen (üstü hiç yazılmayacak) satırlar: sırayı bozmadan sona.
    return [...sirali, ...kalan.values()];
  }
}
