// Ayarlar → Olay içe aktarma (Excel) — Faz 3 / 3.11c. Sözleşme: frontend/packages/api/src/settings.ts
// (importEvents). Dosyayı panel okur, satırları JSON gönderir. Yalnız süper yönetici.
//
// Satır kuralları (sahte API ile aynı; "row" Excel satır no = sıra + 2, ilk satır başlık):
//   telefon Türkiye cep numarası değilse → no_phone   bayi yazılı ama bulunamadıysa → unknown_dealer
//   tarih YYYY-AA-GG değilse → bad_date               aynı yüklemede ya da önceden aynı gün aynı kişi aynı türde → duplicate
//   tür yok (satırda da gövdede de) → no_type         yeni tür adı 60 karakterden uzunsa → bad_type
// Tür: satırdaki ad hazır türle (fold) eşleşirse o, kurumun özel türüyse o, yoksa YENİ tür. Yeni ad varsa ve
// confirmNewTypes true değilse hiçbir şey yazılmadan {needsConfirm, newTypes} döner (kullanıcı onaylar).
// Bayi: bulunamayan ad için karar yoksa yine hiçbir şey yazılmaz, {needsConfirm, unknownDealers} döner
// (benzer bayi önerisiyle). Karar: mevcut bayi kimliği (bağla), 'new' (seçilen üst birim altında aç), 'skip'.
// Kabul edilen her olay hemen kurallara uygulanır (EventProcessorService).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { normPhone } from '../../../common/text/phone.js';
import { fold, normRef, squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import { UnitsService } from '../../units/services/units.service.js';
import { bayiOnerisi } from '../lib/dealer-match.js';
import {
  hazirTurKodu,
  TUR_ADI_EN_FAZLA,
  turAnahtari,
} from '../lib/event-types.js';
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
/** Satırın bayisi: mevcut kimlik, yüklemede açılacak yeni bayi (fold anahtarı) ya da yok. */
type SatirBayi = string | { yeni: string } | null;

/** Bulunamayan bayiler için kullanıcının kararları (anahtar: dosyadaki bayi adı). */
export interface BayiSecenekleri {
  decisions?: Record<string, string>;
  parentId?: string;
  typeId?: string;
  /** true: kararsız bayi sorulmaz, satır atlanır (dış API: makine onay ekranına cevap veremez). */
  skipUnknown?: boolean;
}

@Injectable()
export class EventImportService {
  constructor(
    private readonly repo: EventsRepository,
    private readonly processor: EventProcessorService,
    private readonly crypto: PeopleCryptoService,
    private readonly audit: AuditService,
    private readonly types: EventTypesService,
    private readonly fields: EventFieldsService,
    private readonly units: UnitsService,
  ) {}

  async import(
    user: SessionUser,
    eventType: string | undefined,
    satirlar: OlaySatirGirdisi[],
    ip: string | null,
    yalnizGecmis = false,
    yeniTurOnayi = false,
    bayiSecenek: BayiSecenekleri = {},
  ) {
    if (!user.isSuperAdmin)
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    const adlar = await this.types.labels(user.tenantId);
    // Gövdedeki tür verilmişse hazır ya da kurumun özel türü olmalı
    if (!yeniTurOnayi && eventType && !adlar.has(eventType))
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
        eventType: 'required',
      });
    // Özel türler: eşleştirme anahtarı → kod
    const ozel = await this.types.anahtarlar(user.tenantId);


    const fieldIssues: { row: number; field: string }[] = [];
    const bayiler = await this.repo.dealers(user.tenantId);
    const adla = new Map(bayiler.map((b) => [fold(b.name), b.id]));
    const kodla = new Map(
      bayiler.filter((b) => b.code).map((b) => [normRef(b.code!), b.id]),
    );
    const bayiIdleri = new Set(bayiler.map((b) => b.id));
    const kararlar = new Map(
      Object.entries(bayiSecenek.decisions ?? {}).map(([k, v]) => [
        fold(k),
        String(v),
      ]),
    );
    const bilinmeyen = new Map<string, { name: string; rows: number }>();

    // 1. geçiş: satırları doğrula, türünü çöz; yeni tür adlarını (ilk yazılan hâliyle) topla
    const skipped: { row: number; reason: string }[] = [];
    const gorulen = new Set<string>();
    const yeniler = new Map<string, string>();
    const gecerli: {
      row: number;
      tel: string;
      gun: string;
      bayi: SatirBayi;
      ad: string;
      tur: SatirTuru;
      attributes: Record<string, unknown>;
    }[] = [];
    for (const [i, s] of satirlar.entries()) {
      const row = i + 2;
      const tel = normPhone(String(s.phone ?? ''));
      if (!tel) {
        skipped.push({ row, reason: 'no_phone' });
        continue;
      }
      const bayiYazi = String(s.dealer ?? '').trim();
      let bayi: SatirBayi = bayiYazi
        ? (adla.get(fold(bayiYazi)) ?? kodla.get(normRef(bayiYazi)) ?? null)
        : null;
      if (bayiYazi && !bayi) {
        const key = fold(bayiYazi);
        const karar = kararlar.get(key);
        if (karar === 'new') bayi = { yeni: key };
        else if (karar && bayiIdleri.has(karar)) bayi = karar;
        else {
          // Karar 'skip' ya da hiç yok: karar yoksa onay ekranında sorulur
          if (karar !== 'skip' && !bayiSecenek.skipUnknown) {
            const b = bilinmeyen.get(key);
            if (b) b.rows++;
            else bilinmeyen.set(key, { name: squash(bayiYazi), rows: 1 });
          }
          skipped.push({ row, reason: 'unknown_dealer' });
          continue;
        }
      }
      const gun = String(s.date ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(gun) || Number.isNaN(Date.parse(gun))) {
        skipped.push({ row, reason: 'bad_date' });
        continue;
      }
      let tur: SatirTuru;
      const turAdi = squash(String(s.type ?? '')) || eventType?.trim() || '';
      if (turAdi) {
        const key = turAnahtari(turAdi);
        const bilinen = adlar.has(turAdi) ? turAdi : hazirTurKodu(turAdi) ?? ozel.get(key);
        if (bilinen) tur = { kod: bilinen };
        else if (turAdi.length > TUR_ADI_EN_FAZLA) {
          skipped.push({ row, reason: 'bad_type' });
          continue;
        } else {
          tur = { yeni: key };
          if (!yeniler.has(key)) yeniler.set(key, turAdi);
        }
      } else {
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
        attributes: s.attributes ?? {},
      });
    }

    // Yeni tür ya da kararsız bayi varsa: sınır denetimi, sonra onay (onaysız HİÇBİR ŞEY yazılmaz)
    if (yeniler.size)
      await this.types.sinirKontrol(user.tenantId, yeniler.size);
    if ((yeniler.size && !yeniTurOnayi) || bilinmeyen.size) {
      return {
        needsConfirm: true as const,
        newTypes: yeniTurOnayi ? [] : [...yeniler.values()],
        unknownDealers: [...bilinmeyen.values()].map((b) => {
          const o = bayiOnerisi(b.name, bayiler);
          return { ...b, suggestion: o ? { id: o.id, name: o.name } : null };
        }),
      };
    }

    // Açılacak bayiler: yalnız geçerli satırlarda geçenler; ad dosyadaki ilk yazılış
    const yeniBayiler = new Map<string, string>();
    for (const r of gecerli)
      if (r.bayi && typeof r.bayi === 'object' && !yeniBayiler.has(r.bayi.yeni))
        yeniBayiler.set(
          r.bayi.yeni,
          squash(String(satirlar[r.row - 2].dealer)),
        );
    if (yeniBayiler.size) {
      if (!bayiSecenek.parentId)
        throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
          dealerParent: 'required',
        });
      if (
        !bayiSecenek.typeId ||
        !(await this.repo.isDealerType(user.tenantId, bayiSecenek.typeId))
      )
        throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
          dealerType: 'required',
        });
    }
    const yeniKodlar = await this.types.olustur(user, yeniler, ip);
    for (const [key, ad] of yeniler) {
      const kod = yeniKodlar.get(key);
      if (kod) adlar.set(kod, ad);
    }
    const kodu = (t: SatirTuru) =>
      'kod' in t ? t.kod : yeniKodlar.get(t.yeni)!;

    // Yeni bayiler birim olarak açılır (birim kuralları geçerli: aynı üst altında aynı ad olmaz, kapsam).
    // Açılamayan bayinin satırları dealer_failed ile atlanır, diğerleri sürer.
    const yeniBayiIdleri = new Map<string, string>();
    for (const [key, ad] of yeniBayiler) {
      try {
        const b = await this.units.create(
          user,
          {
            name: ad,
            parentId: bayiSecenek.parentId!,
            typeId: bayiSecenek.typeId!,
            code: '',
            address: '',
            city: '',
            contact: '',
          },
          ip,
        );
        yeniBayiIdleri.set(key, b.id);
      } catch {
        // kimlik yok: satırları aşağıda atlanır
      }
    }

    const alanlar = await this.fields.discover(user, gecerli.map(r => r.attributes), ip, yeniTurOnayi);
    // 2. geçiş: olayları yaz
    const yeniOlaylar: string[] = [];
    const kullanilan = new Set<string>();
    for (const r of gecerli) {
      let bayiId: string | null = null;
      if (typeof r.bayi === 'string') bayiId = r.bayi;
      else if (r.bayi) {
        bayiId = yeniBayiIdleri.get(r.bayi.yeni) ?? null;
        if (!bayiId) {
          skipped.push({ row: r.row, reason: 'dealer_failed' });
          continue;
        }
      }
      const tur = kodu(r.tur);
      kullanilan.add(tur);
      const ek = this.fields.dogrula(alanlar, r.attributes);
      for (const field of ek.bad) fieldIssues.push({ row: r.row, field });
      const id = await this.repo.insert({
        tenantId: user.tenantId,
        eventType: tur,
        on: r.gun,
        phoneEnc: this.crypto.encryptPhone(r.tel),
        phoneBidx: this.crypto.phoneIndex(r.tel),
        last4: r.tel.slice(-4),
        name: r.ad,
        dealerId: bayiId,
        category: null,
        attributes: ek.attributes,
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
          newDealers: yeniBayiIdleri.size,
          skipped: skipped.length,
          history: yalnizGecmis,
        },
        ip,
      }),
    );
    skipped.sort((a, b) => a.row - b.row);
    return {
      accepted: yeniOlaylar.length,
      skipped,
      matchedRules,
      fieldIssues,
      newDealers: yeniBayiIdleri.size,
    };
  }
}
