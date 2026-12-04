// Ayarlar → Olay içe aktarma (Excel) — Faz 3 / 3.11c. Sözleşme: frontend/packages/api/src/settings.ts
// (importEvents). Dosyayı panel okur, satırları JSON gönderir. Yalnız süper yönetici.
//
// Satır kuralları (sahte API ile aynı; "row" Excel satır no = sıra + 2, ilk satır başlık):
//   telefon Türkiye cep numarası değilse → no_phone   bayi yazılı ama bulunamadıysa → unknown_dealer
//   tarih YYYY-AA-GG değilse → bad_date               aynı yüklemede ya da önceden aynı gün aynı kişi aynı türde → duplicate
//   tür yok (satırda da gövdede de) → no_type         yeni tür adı 60 karakterden uzunsa → bad_type
// Tür: satırdaki ad hazır türle (fold) eşleşirse o, kurumun özel türüyse o, yoksa YENİ tür. Yeni ad varsa ve
// confirmNewTypes true değilse hiçbir şey yazılmadan {needsConfirm, newTypes} döner (kullanıcı onaylar).
// Kabul edilen her olay hemen kurallara uygulanır (EventProcessorService).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { normPhone } from '../../../common/text/phone.js';
import { fold, normRef, squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import {
  hazirTurKodu,
  TUR_ADI_EN_FAZLA,
  turAnahtari,
} from '../lib/event-types.js';
import { OLAYLAR } from '../lib/rule-rules.js';
import { EventsRepository } from '../repositories/events.repository.js';
import { EventProcessorService } from './event-processor.service.js';
import { EventFieldsService } from './event-fields.service.js';
import { EventTypesService } from './event-types.service.js';

export interface OlaySatirGirdisi {
  phone: string;
  name?: string;
  dealer?: string;
  date: string;
  /** Olay türü adı; boşsa gövdedeki eventType kullanılır. */
  type?: string;
  /** Ek alanlar: alan kodu → ham değer (kayıt defterinde tanımlı olmalı; geçersiz değer atlanır). */
  attributes?: Record<string, unknown>;
}

/** Satırın türü: bilinen kod ya da henüz açılmamış yeni tür (anahtarıyla). */
type SatirTuru = { kod: string } | { yeni: string };

@Injectable()
export class EventImportService {
  constructor(
    private readonly repo: EventsRepository,
    private readonly processor: EventProcessorService,
    private readonly crypto: PeopleCryptoService,
    private readonly audit: AuditService,
    private readonly types: EventTypesService,
    private readonly fields: EventFieldsService,
  ) {}

  async import(
    user: SessionUser,
    eventType: string | undefined,
    satirlar: OlaySatirGirdisi[],
    ip: string | null,
    yalnizGecmis = false,
    yeniTurOnayi = false,
  ) {
    if (!user.isSuperAdmin)
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    const adlar = await this.types.labels(user.tenantId);
    // Gövdedeki tür verilmişse hazır ya da kurumun özel türü olmalı
    if (eventType && !adlar.has(eventType))
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
        eventType: 'required',
      });
    // Özel türler: eşleştirme anahtarı → kod
    const ozel = await this.types.anahtarlar(user.tenantId);

    const alanlar = await this.fields.tanimlar(user.tenantId);
    const fieldIssues: { row: number; field: string }[] = [];
    const bayiler = await this.repo.dealers(user.tenantId);
    const adla = new Map(bayiler.map((b) => [fold(b.name), b.id]));
    const kodla = new Map(
      bayiler.filter((b) => b.code).map((b) => [normRef(b.code!), b.id]),
    );

    // 1. geçiş: satırları doğrula, türünü çöz; yeni tür adlarını (ilk yazılan hâliyle) topla
    const skipped: { row: number; reason: string }[] = [];
    const gorulen = new Set<string>();
    const yeniler = new Map<string, string>();
    const gecerli: {
      row: number;
      tel: string;
      gun: string;
      bayi: string | null;
      ad: string;
      tur: SatirTuru;
      attributes: Record<string, string | number>;
    }[] = [];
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
      let tur: SatirTuru;
      const turAdi = squash(String(s.type ?? ''));
      if (turAdi) {
        const key = turAnahtari(turAdi);
        const bilinen = hazirTurKodu(turAdi) ?? ozel.get(key);
        if (bilinen) tur = { kod: bilinen };
        else if (turAdi.length > TUR_ADI_EN_FAZLA) {
          skipped.push({ row, reason: 'bad_type' });
          continue;
        } else {
          tur = { yeni: key };
          if (!yeniler.has(key)) yeniler.set(key, turAdi);
        }
      } else if (eventType) tur = { kod: eventType };
      else {
        skipped.push({ row, reason: 'no_type' });
        continue;
      }
      // Aynı kişi aynı gün aynı türde bir kez
      const anahtar = `${tel}|${gun}|${'kod' in tur ? tur.kod : `yeni:${tur.yeni}`}`;
      if (gorulen.has(anahtar)) {
        skipped.push({ row, reason: 'duplicate' });
        continue;
      }
      gorulen.add(anahtar);
      const ek = this.fields.dogrula(alanlar, s.attributes);
      for (const field of ek.bad) fieldIssues.push({ row, field });
      gecerli.push({
        row,
        tel,
        gun,
        bayi,
        ad:
          String(s.name ?? '')
            .trim()
            .slice(0, 120) || '—',
        tur,
        attributes: ek.attributes,
      });
    }

    // Yeni tür varsa: sınır denetimi, sonra onay (onaysız HİÇBİR ŞEY yazılmaz)
    if (yeniler.size) {
      await this.types.sinirKontrol(user.tenantId, yeniler.size);
      if (!yeniTurOnayi)
        return { needsConfirm: true as const, newTypes: [...yeniler.values()] };
    }
    const yeniKodlar = await this.types.olustur(user, yeniler, ip);
    for (const [key, ad] of yeniler) {
      const kod = yeniKodlar.get(key);
      if (kod) adlar.set(kod, ad);
    }
    const kodu = (t: SatirTuru) =>
      'kod' in t ? t.kod : yeniKodlar.get(t.yeni)!;

    // 2. geçiş: olayları yaz
    const yeniOlaylar: string[] = [];
    const kullanilan = new Set<string>();
    for (const r of gecerli) {
      const tur = kodu(r.tur);
      kullanilan.add(tur);
      const id = await this.repo.insert({
        tenantId: user.tenantId,
        eventType: tur,
        on: r.gun,
        phoneEnc: this.crypto.encryptPhone(r.tel),
        phoneBidx: this.crypto.phoneIndex(r.tel),
        last4: r.tel.slice(-4),
        name: r.ad,
        dealerId: r.bayi,
        category: null,
        attributes: r.attributes,
        // Geçmiş yükleme (K17): olay sayılır ama hiçbir kurala uygulanmaz, SMS gitmez
        source: yalnizGecmis ? 'history' : 'import',
        userId: user.userId,
      });
      if (!id)
        skipped.push({ row: r.row, reason: 'duplicate' }); // önceki yüklemede vardı
      else yeniOlaylar.push(id);
    }

    if (!yalnizGecmis)
      for (const id of yeniOlaylar) await this.processor.process(id);
    let matchedRules = 0;
    if (!yalnizGecmis)
      for (const t of kullanilan)
        matchedRules += (await this.repo.rulesFor(user.tenantId, t)).filter(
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
          event: [...kullanilan].map((t) => adlar.get(t) ?? t).join(', '),
          accepted: yeniOlaylar.length,
          skipped: skipped.length,
          history: yalnizGecmis,
        },
        ip,
      }),
    );
    skipped.sort((a, b) => a.row - b.row);
    return { accepted: yeniOlaylar.length, skipped, matchedRules, fieldIssues };
  }
}
