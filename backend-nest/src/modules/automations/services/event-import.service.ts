// Ayarlar → Olay içe aktarma (Excel) — Faz 3 / 3.11c. Sözleşme: frontend/packages/api/src/settings.ts
// (importEvents). Dosyayı panel okur, satırları JSON gönderir. Yalnız süper yönetici.
//
// Satır kuralları (sahte API ile aynı; "row" Excel satır no = sıra + 2, ilk satır başlık):
//   telefon Türkiye cep numarası değilse → no_phone   bayi yazılı ama bulunamadıysa → unknown_dealer
//   tarih YYYY-AA-GG değilse → bad_date               aynı yüklemede ya da önceden aynı gün aynı kişi → duplicate
// Kabul edilen her olay hemen kurallara uygulanır (EventProcessorService).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { normPhone } from '../../../common/text/phone.js';
import { fold, normRef } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import { OLAYLAR } from '../lib/rule-rules.js';
import { EventsRepository } from '../repositories/events.repository.js';
import { EventProcessorService } from './event-processor.service.js';

export interface OlaySatirGirdisi {
  phone: string;
  name?: string;
  dealer?: string;
  date: string;
}

@Injectable()
export class EventImportService {
  constructor(
    private readonly repo: EventsRepository,
    private readonly processor: EventProcessorService,
    private readonly crypto: PeopleCryptoService,
    private readonly audit: AuditService,
  ) {}

  async import(
    user: SessionUser,
    eventType: string,
    satirlar: OlaySatirGirdisi[],
    ip: string | null,
    yalnizGecmis = false,
  ) {
    if (!user.isSuperAdmin)
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    const olay = OLAYLAR.find((o) => o.type === eventType);
    if (!olay)
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
        eventType: 'required',
      });

    const bayiler = await this.repo.dealers(user.tenantId);
    const adla = new Map(bayiler.map((b) => [fold(b.name), b.id]));
    const kodla = new Map(
      bayiler.filter((b) => b.code).map((b) => [normRef(b.code!), b.id]),
    );

    const skipped: { row: number; reason: string }[] = [];
    const gorulen = new Set<string>();
    const yeniOlaylar: string[] = [];
    for (const [i, s] of satirlar.entries()) {
      const row = i + 2;
      const tel = normPhone(String(s.phone ?? ''));
      if (!tel) {
        skipped.push({ row, reason: 'no_phone' });
        continue;
      }
      const bayiYazi = String(s.dealer ?? '').trim();
      const bayi = bayiYazi
        ? (adla.get(fold(bayiYazi)) ?? kodla.get(normRef(bayiYazi)) ?? null)
        : null;
      if (bayiYazi && !bayi) {
        skipped.push({ row, reason: 'unknown_dealer' });
        continue;
      }
      const gun = String(s.date ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(gun) || Number.isNaN(Date.parse(gun))) {
        skipped.push({ row, reason: 'bad_date' });
        continue;
      }
      const anahtar = `${tel}|${gun}`;
      if (gorulen.has(anahtar)) {
        skipped.push({ row, reason: 'duplicate' });
        continue;
      }
      gorulen.add(anahtar);
      const id = await this.repo.insert({
        tenantId: user.tenantId,
        eventType,
        on: gun,
        phoneEnc: this.crypto.encryptPhone(tel),
        phoneBidx: this.crypto.phoneIndex(tel),
        last4: tel.slice(-4),
        name:
          String(s.name ?? '')
            .trim()
            .slice(0, 120) || '—',
        dealerId: bayi,
        category: null,
        // Geçmiş yükleme (K17): olay sayılır ama hiçbir kurala uygulanmaz, SMS gitmez
        source: yalnizGecmis ? 'history' : 'import',
        userId: user.userId,
      });
      if (!id)
        skipped.push({ row, reason: 'duplicate' }); // önceki yüklemede vardı
      else yeniOlaylar.push(id);
    }

    if (!yalnizGecmis)
      for (const id of yeniOlaylar) await this.processor.process(id);
    const matchedRules = yalnizGecmis
      ? 0
      : (await this.repo.rulesFor(user.tenantId, eventType)).filter(
          (k) => k.status === 'active',
        ).length;

    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'event.import',
        subjectType: 'event',
        subjectId: null,
        meta: {
          event: olay.label,
          accepted: yeniOlaylar.length,
          skipped: skipped.length,
          history: yalnizGecmis,
        },
        ip,
      }),
    );
    return { accepted: yeniOlaylar.length, skipped, matchedRules };
  }
}
