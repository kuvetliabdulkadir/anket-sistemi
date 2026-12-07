// Kişilere toplu işlem: gruba ekle, birim değiştir, pasife al, aktifleştir.
// 18 Kasım 2026'da people.service.ts'ten ayrıldı; davranış ve günlük kaydı aynı.
import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { UnitsRepository } from '../../units/repositories/units.repository.js';
import type { BulkDto } from '../dto/bulk.dto.js';
import { PeopleRepository } from '../repositories/people.repository.js';
import { aktifBirim, kisiCakismasiniCevir, kisiDenetimi, peopleErrors } from '../lib/people-shared.js';
import type { BulkResult } from '../people.types.js';

/** Sayısal kimlikleri sayı sırasıyla dizer (önce uzunluk, sonra metin: baştaki sıfır yok). */
const idSirasi = (a: string, b: string): number =>
  a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

@Injectable()
export class PeopleBulkService {
  constructor(
    private readonly repo: PeopleRepository,
    private readonly units: UnitsRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
  ) {}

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
      // Grup üyeliği yazmak groups.manage ister. Uç people.manage ile korunuyor; bu eylem
      // olmasa aynı üyelik POST /groups/:id/members'ın istediği izni atlatarak yazılırdı.
      if (!yetki.permissions.includes('groups.manage')) {
        throw peopleErrors.actionForbidden('groups.manage');
      }
      const bulunan = await this.repo.staticGroupIds(
        user.tenantId,
        dto.value ? [dto.value] : [],
      );
      grupId = bulunan[0] ?? null;
      if (!grupId) throw peopleErrors.validation({ value: 'invalid' });
    }
    if (dto.action === 'changeUnit') {
      if (!dto.value) throw peopleErrors.validation({ value: 'required' });
      birim = await aktifBirim(this.units, user.tenantId, dto.value, yetki.scope);
    }

    const kisiler = await this.repo.findManyByIds(
      user.tenantId,
      dto.ids,
      yetki.scope,
    );
    const bulunanlar = new Map(kisiler.map((p) => [p.id, p]));

    // Aktifleştirmenin iki engeli, kişi başına sorgu atmadan:
    const numarasiAlinmis =
      dto.action === 'reactivate'
        ? await this.repo.phoneTakenBy(user.tenantId, dto.ids)
        : new Set<string>();
    // Aynı birim birçok kişide tekrar eder; bir kez sorulur.
    const birimDurumu = new Map<string, boolean>();
    const birimAcik = async (unitId: string): Promise<boolean> => {
      if (!birimDurumu.has(unitId)) {
        const b = await this.units.findById(user.tenantId, unitId, yetki.scope);
        birimDurumu.set(unitId, !!b && b.status === 'active');
      }
      return birimDurumu.get(unitId)!;
    };

    let done = 0;
    let skipped = 0;
    const an = new Date();

    await kisiCakismasiniCevir(() =>
      this.repo.transaction(async (trx) => {
        // Seçilen kişiler baştan, ID sırasıyla kilitlenir: gönderim ve Excel aktarımı da bu
        // sırayı kullanır. İstek sırasıyla tek tek kilitlemek onlarla çapraz bekleyip
        // kilitlenmeye (deadlock) yol açıyordu. Gruba eklemede yabancı anahtar düzeyi yeter.
        await this.repo.lockPeople(
          trx,
          kisiler.map((p) => p.id),
          dto.action === 'addToGroup' ? 'keyShare' : 'update',
        );
        // Gruba eklemede üyelikler de ID sırasıyla yazılır: aynı (grup, kişi) üyeliğini yazan
        // ikinci işlem birincinin bitmesini bekler; iki yönetici aynı kişileri farklı sırayla
        // eklerse ortada birbirini bekliyordu. Diğer işlemlerde sıra önemsiz (kilit baştan alındı).
        const sira =
          dto.action === 'addToGroup' ? [...dto.ids].sort(idSirasi) : dto.ids;
        for (const id of sira) {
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

          if (dto.action === 'reactivate') {
            // Tekil aktifleştirmedeki iki engelin aynısı; burada hata atılmaz, satır atlanır:
            // 200 kişilik seçimde tek kusurlu kayıt yüzünden işlemin tamamı iptal olmamalı.
            if (p.status === 'active') {
              skipped += 1;
              continue;
            }
            if (numarasiAlinmis.has(p.id)) {
              skipped += 1; // numarası bu arada başka bir aktif kişiye verilmiş
              continue;
            }
            if (!(await birimAcik(p.unit_id))) {
              skipped += 1; // birimi pasif: önce birim açılmalı, yoksa kişi ağaçta kayıp olur
              continue;
            }
            await this.repo.lockPerson(trx, p.id);
            await this.repo.setStatus(trx, p.id, true);
            await this.repo.moveAssignment(trx, p.id, p.unit_id, an);
            await this.repo.appendHistory(trx, {
              personId: p.id,
              field: 'status',
              oldValue: 'passive',
              newValue: 'active',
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
        await kisiDenetimi(this.audit, trx, user, 'person.bulk', null, {
          op: dto.action,
          value: dto.value ?? null,
          done: String(done),
          skipped: String(skipped),
        }, ip);
      }),
    );

    return { done, skipped };
  }
}
