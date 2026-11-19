// Birim senkron çekirdeği: gelen satırlardan FARK PLANI çıkarır. Veritabanına yazmaz.
//
// Akış: kaynak -> eşle -> doğrula -> FARK PLANI -> uygula
//                                     ^ burası
//
// Kişi planından (plan.ts) ayrı duruyor çünkü iş başka: orada her satır bağımsız bir
// kişi, burada satırlar BİRBİRİNE bağlı bir ağaç. Üst birim dosyadaki başka bir satır
// olabilir, o yüzden ağaç iki geçişte kurulur:
//   1. geçiş: satırları tanı, eşleştir, kendi alanlarını doğrula
//   2. geçiş: üst bağlarını çöz, döngü ve derinlik denetle
//
// Eşleştirme sırası: kod varsa kod (kurum genelinde tekil), yoksa üst + ad. İkincisi
// şart: kurulu sistemde birimlerin çoğunda kod boş, yalnız koda bakan bir aktarım
// hepsini yeniden oluştururdu.
import { EN_FAZLA_KADEME } from '../../units/services/units.service.js';
import { fold, normRef, squash } from '../../../common/text/text.js';
import type { PlanCounts, RowError, RowStatus } from '../sync.types.js';
import type {
  ExistingUnit,
  PlannedUnitRow,
  SourceUnitRow,
  UnitLookup,
  UnitSyncPlan,
  UnitWrite,
} from '../unit-sync.types.js';

const hata = (column: string, value: string, message: string): RowError => ({
  column,
  value,
  message,
});

/** Üst birim anahtarı: aynı üstün altında ad tekildir. */
const adAnahtari = (parentId: string | null, ad: string): string => `${parentId ?? 'KOK'}|${fold(ad)}`;

/** Satırın çözülmüş üstü: var olan birim, dosyadaki satır ya da çözülemedi. */
type UstCozum =
  | { tur: 'mevcut'; birim: ExistingUnit }
  | { tur: 'satir'; rowNo: number }
  | { tur: 'yok' };

/**
 * Fark planını kurar. Saf fonksiyon: `lookup` içindeki her şey önceden okunmuştur.
 */
export function buildUnitPlan(rows: SourceUnitRow[], lookup: UnitLookup): UnitSyncPlan {
  // --- Hazırlık: dosya içi anahtarlar ---
  // Aynı kod ya da aynı (üst, ad) iki satırda geçiyorsa ikisi de "tekrar" sayılır:
  // hangisinin doğru olduğunu bilemeyiz, sessizce birini yazmak yanlış olur.
  const kodSayaci = new Map<string, number[]>();
  const adSayaci = new Map<string, number[]>();

  for (const r of rows) {
    const kod = normRef(r.code);
    if (kod) kodSayaci.set(kod, [...(kodSayaci.get(kod) ?? []), r.rowNo]);
    const ad = fold(squash(r.name));
    if (ad) {
      const anahtar = `${fold(squash(r.parentRef))}|${ad}`;
      adSayaci.set(anahtar, [...(adSayaci.get(anahtar) ?? []), r.rowNo]);
    }
  }

  // Dosyadaki satırlara kod ve adla erişim (üst birim çözümünde gerekir).
  const satirKodu = new Map<string, SourceUnitRow>();
  const satirAdi = new Map<string, SourceUnitRow[]>();
  for (const r of rows) {
    const kod = normRef(r.code);
    if (kod && !satirKodu.has(kod)) satirKodu.set(kod, r);
    const ad = fold(squash(r.name));
    if (ad) satirAdi.set(ad, [...(satirAdi.get(ad) ?? []), r]);
  }

  // --- 1. geçiş: satırın kendi alanları ---
  const planlanan = new Map<number, PlannedUnitRow>();
  const eslesen = new Map<number, ExistingUnit | null>();

  for (const r of rows) {
    const ad = squash(r.name);
    const kod = normRef(r.code) || null;
    const errors: RowError[] = [];

    if (!ad) errors.push(hata('Birim adı', r.name, 'Birim adı boş'));

    // Dosya içi tekrar: önce bu, çünkü tekrar eden satırın eşleşmesi anlamsız.
    const kodTekrar = kod ? (kodSayaci.get(kod) ?? []).length > 1 : false;
    const adTekrar = ad
      ? (adSayaci.get(`${fold(squash(r.parentRef))}|${fold(ad)}`) ?? []).length > 1
      : false;

    // Eşleştirme: kod birinci anahtar, yoksa üst + ad (üst 2. geçişte çözülür, burada
    // yalnız var olan birimlere bakılır).
    const mevcut = kod ? (lookup.byCode.get(kod) ?? null) : null;
    eslesen.set(r.rowNo, mevcut);

    // Tür: yeni birimde zorunlu, güncellemede boş bırakılırsa mevcut tür korunur.
    const turAdi = fold(squash(r.typeRaw));
    const typeId = turAdi ? (lookup.types.get(turAdi) ?? null) : null;
    if (turAdi && !typeId) {
      errors.push(hata('Tür', r.typeRaw, 'Bilinmeyen birim türü'));
    } else if (!turAdi && !mevcut) {
      errors.push(hata('Tür', '', 'Tür boş'));
    }

    planlanan.set(r.rowNo, {
      rowNo: r.rowNo,
      status: errors.length ? 'error' : kodTekrar || adTekrar ? 'duplicate' : 'new',
      name: ad || r.name,
      errors,
      warnings: [...r.warnings],
      matchId: mevcut?.id ?? null,
      write: null,
    });
  }

  // --- 2. geçiş: üst bağı, döngü, derinlik ---
  const ustCozumu = new Map<number, UstCozum>();

  for (const r of rows) {
    const satir = planlanan.get(r.rowNo)!;
    if (satir.status === 'error' || satir.status === 'duplicate') continue;

    const ustRef = squash(r.parentRef);
    if (!ustRef) {
      // Üst boş: satır kurumun kökü olabilir ya da kökün altına bağlanır.
      const kendisi = eslesen.get(r.rowNo);
      ustCozumu.set(
        r.rowNo,
        kendisi && kendisi.id === lookup.root?.id
          ? { tur: 'yok' } // kökün kendisi: üstü yok, olması da gerekmiyor
          : lookup.root
            ? { tur: 'mevcut', birim: lookup.root }
            : { tur: 'yok' },
      );
      continue;
    }

    ustCozumu.set(r.rowNo, ustuCoz(ustRef, r.rowNo, lookup, satirKodu, satirAdi, planlanan));
  }

  // Üst bağı iki turda sabitlenir:
  //   a) Üst dosyadaki bir satırsa ama o satır VAR OLAN bir birimle eşleşmişse, üst o
  //      birimdir. Yoksa dosyada hem üstü hem altı geçen ağaçta alt satır "yeni" sayılır
  //      ve var olan birim ikinci kez yazılırdı.
  //   b) Kodsuz satır, üstü çözüldükten sonra üst + ad ile eşleşebilir.
  // İki tur, (b) ile eşleşen bir satırın altındaki satırın da (a)'dan yararlanması için.
  for (let tur = 0; tur < 2; tur += 1) {
    for (const r of rows) {
      const satir = planlanan.get(r.rowNo)!;
      if (satir.status === 'error' || satir.status === 'duplicate') continue;

      const ust = ustCozumu.get(r.rowNo);
      if (ust?.tur === 'satir') {
        const ustBirim = eslesen.get(ust.rowNo);
        if (ustBirim) ustCozumu.set(r.rowNo, { tur: 'mevcut', birim: ustBirim });
      }

      const cozulmus = ustCozumu.get(r.rowNo);
      if (!satir.matchId && cozulmus?.tur === 'mevcut') {
        const bulunan = lookup.byParentAndName.get(adAnahtari(cozulmus.birim.id, satir.name));
        if (bulunan) {
          satir.matchId = bulunan.id;
          eslesen.set(r.rowNo, bulunan);
        }
      }
    }
  }

  for (const r of rows) {
    const satir = planlanan.get(r.rowNo)!;
    if (satir.status === 'error' || satir.status === 'duplicate') continue;

    const ust = ustCozumu.get(r.rowNo) ?? { tur: 'yok' as const };
    const kendisi = eslesen.get(r.rowNo) ?? null;
    const kokSatiri = !squash(r.parentRef) && kendisi?.id === lookup.root?.id;

    if (ust.tur === 'yok' && !kokSatiri) {
      satir.status = 'error';
      satir.errors.push(hata('Üst birim', r.parentRef, 'Bilinmeyen üst birim'));
      continue;
    }

    // Döngü: dosya içi üst zinciri kendine dönüyor mu.
    if (ust.tur === 'satir' && zincirDonuyor(r.rowNo, ustCozumu)) {
      satir.status = 'error';
      satir.errors.push(hata('Üst birim', r.parentRef, 'Üst birim zinciri kendine dönüyor'));
      continue;
    }

    // Kademe: kök 1. kademedir.
    const kademe = kademeHesapla(r.rowNo, ustCozumu);
    if (kademe > EN_FAZLA_KADEME) {
      satir.status = 'error';
      satir.errors.push(
        hata('Üst birim', r.parentRef, `Ağaç ${EN_FAZLA_KADEME} kademeden derin olamaz`),
      );
      continue;
    }

    const eslesmis = eslesen.get(r.rowNo) ?? null;

    // Kapsam: yöneticinin göremediği birime dokunulamaz; yeni birimin üstü de kapsamda olmalı.
    if (lookup.scope.size > 0) {
      const bakilacak = eslesmis?.id ?? (ust.tur === 'mevcut' ? ust.birim.id : null);
      if (bakilacak && !lookup.scope.has(bakilacak)) {
        satir.status = 'error';
        satir.errors.push(hata('Birim adı', satir.name, 'Bu birim yetki kapsamınızın dışında'));
        continue;
      }
    }

    const write: UnitWrite = {
      name: satir.name,
      // Kod dosyadaki yazılışıyla yazılır; tekillik ve karşılaştırma normRef ile yapılır.
      // (normRef büyük harfe çevirir: onu yazsaydık var olan 'kalite' kodu sessizce 'KALITE' olurdu.)
      code: squash(r.code) || null,
      typeId:
        (fold(squash(r.typeRaw)) ? lookup.types.get(fold(squash(r.typeRaw))) : null) ??
        eslesmis?.type_id ??
        '',
      parentId: ust.tur === 'mevcut' ? ust.birim.id : null,
      parentRowNo: ust.tur === 'satir' ? ust.rowNo : null,
      address: squash(r.address) || null,
      city: squash(r.city) || null,
      contact: squash(r.contact) || null,
    };

    if (eslesmis) {
      satir.status = degisiklikVar(eslesmis, write, ust) ? 'update' : 'unchanged';
      satir.matchId = eslesmis.id;
    } else {
      satir.status = 'new';
    }
    satir.write = write;
  }

  const rowsOut = rows.map((r) => planlanan.get(r.rowNo)!);
  return { rows: rowsOut, counts: sayaclar(rowsOut) };
}

/** Üst referansı (kod ya da ad) hangi birime/satıra denk geliyor. */
function ustuCoz(
  ustRef: string,
  rowNo: number,
  lookup: UnitLookup,
  satirKodu: Map<string, SourceUnitRow>,
  satirAdi: Map<string, SourceUnitRow[]>,
  planlanan: Map<number, PlannedUnitRow>,
): UstCozum {
  const kod = normRef(ustRef);
  const ad = fold(ustRef);

  // 1. Dosyadaki satır (kod): ağaç tek dosyadan kurulabilsin.
  const kodSatiri = satirKodu.get(kod);
  if (kodSatiri && kodSatiri.rowNo !== rowNo && kullanilabilir(kodSatiri.rowNo, planlanan)) {
    return { tur: 'satir', rowNo: kodSatiri.rowNo };
  }

  // 2. Var olan birim (kod).
  const kodBirimi = lookup.byCode.get(kod);
  if (kodBirimi) return { tur: 'mevcut', birim: kodBirimi };

  // 3. Dosyadaki satır (ad) — tek eşleşme varsa.
  const adSatirlari = (satirAdi.get(ad) ?? []).filter(
    (x) => x.rowNo !== rowNo && kullanilabilir(x.rowNo, planlanan),
  );
  if (adSatirlari.length === 1) return { tur: 'satir', rowNo: adSatirlari[0]!.rowNo };

  // 4. Var olan birim (ad) — tek eşleşme varsa. Birden fazlaysa hangisi olduğu belirsiz.
  const adBirimleri = lookup.byName.get(ad) ?? [];
  if (adBirimleri.length === 1) return { tur: 'mevcut', birim: adBirimleri[0]! };

  return { tur: 'yok' };
}

/** Hatalı ya da tekrar eden satır üst olarak kullanılamaz. */
function kullanilabilir(rowNo: number, planlanan: Map<number, PlannedUnitRow>): boolean {
  const s = planlanan.get(rowNo);
  return !!s && s.status !== 'error' && s.status !== 'duplicate';
}

/** Dosya içi üst zinciri kendine dönüyor mu (A→B→A). */
function zincirDonuyor(rowNo: number, ustCozumu: Map<number, UstCozum>): boolean {
  const gorulen = new Set<number>([rowNo]);
  let simdiki = ustCozumu.get(rowNo);

  while (simdiki?.tur === 'satir') {
    if (gorulen.has(simdiki.rowNo)) return true;
    gorulen.add(simdiki.rowNo);
    simdiki = ustCozumu.get(simdiki.rowNo);
  }
  return false;
}

/** Satırın kaçıncı kademeye düşeceği. Kök 1. kademe. */
function kademeHesapla(rowNo: number, ustCozumu: Map<number, UstCozum>): number {
  let kademe = 1;
  const gorulen = new Set<number>([rowNo]);
  let simdiki = ustCozumu.get(rowNo);

  while (simdiki) {
    if (simdiki.tur === 'mevcut') return kademe + simdiki.birim.depth + 1;
    if (simdiki.tur === 'yok') return kademe;
    if (gorulen.has(simdiki.rowNo)) return kademe; // döngü ayrıca raporlanıyor
    gorulen.add(simdiki.rowNo);
    kademe += 1;
    simdiki = ustCozumu.get(simdiki.rowNo);
    if (kademe > EN_FAZLA_KADEME + 1) return kademe; // erken çık: sınır zaten aşıldı
  }
  return kademe;
}

/** Güncelleme gerekiyor mu: alanlardan biri bile farklıysa evet. */
function degisiklikVar(mevcut: ExistingUnit, write: UnitWrite, ust: UstCozum): boolean {
  if (fold(mevcut.name) !== fold(write.name)) return true;
  // Kod karşılaştırması `fold` ile: normRef Türkçe büyütme yapıyor ('kalite' → 'KALİTE'),
  // o yüzden yalnız yazılışı farklı kodlar değişiklik gibi görünürdü.
  if (fold(mevcut.code ?? '') !== fold(write.code ?? '')) return true;
  if (write.typeId && mevcut.type_id !== write.typeId) return true;
  if (ust.tur === 'mevcut' && mevcut.parent_id !== ust.birim.id) return true;
  // Dosyadaki bir satırın altına taşınıyorsa üst kimliği henüz yok: uygulama anında bakılır.
  if (ust.tur === 'satir') return true;
  if ((mevcut.address ?? '') !== (write.address ?? '')) return true;
  if ((mevcut.city ?? '') !== (write.city ?? '')) return true;
  if ((mevcut.contact ?? '') !== (write.contact ?? '')) return true;
  // Pasif birim dosyada geçiyorsa yeniden açılacak: değişiklik sayılır.
  return mevcut.status === 'passive';
}

function sayaclar(rows: PlannedUnitRow[]): PlanCounts {
  const say = (s: RowStatus) => rows.filter((r) => r.status === s).length;
  return {
    valid: say('new') + say('update'),
    warning: rows.filter((r) => r.status !== 'error' && r.warnings.length > 0).length,
    error: say('error'),
    unchanged: say('unchanged'),
    duplicate: say('duplicate'),
  };
}
