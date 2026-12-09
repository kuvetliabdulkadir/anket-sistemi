// Senkron çekirdeği: gelen satırlardan FARK PLANI çıkarır. Veritabanına hiçbir şey yazmaz.
//
// Akış: kaynak -> eşle -> doğrula -> FARK PLANI -> uygula
//                                     ^ burası
//
// Saf fonksiyon: bütün okumalar çağıran tarafından hazır verilir (SyncLookup), satır başına
// sorgu yoktur. Böylece 500 satırlık dosya birkaç sorguyla planlanır ve çekirdek testte
// sahte veriyle çalıştırılabilir.
//
// Doğrulama kuralları elle eklemeyle AYNI dosyadan gelir (people/person-rules.ts). Tek fark
// sunum: elle eklemede hata alan koduyla 422 dönüyor, burada satıra Türkçe mesaj olarak
// yazılıyor — mesajlar ekranın sahte API'siyle birebir aynı
// (frontend/packages/api/src/mock/handlers/importCheck.ts).
import { maskPhone } from '../../../common/text/phone.js';
import { fold } from '../../../common/text/text.js';
import { fieldErrors, normalizePerson } from '../../people/lib/person-rules.js';
import type { PersonType } from '../../people/people.types.js';
import type {
  CandidateRef,
  ExistingRow,
  PlanCounts,
  PlannedRow,
  RowError,
  RowWrite,
  SourceRow,
  SyncLookup,
  SyncPlan,
} from '../sync.types.js';

/** Alan kodu -> ekranda görünen kolon adı ve mesaj. Kural person-rules'ta, metin burada. */
const ALAN_MESAJI: Record<string, { column: string; message: string }> = {
  'firstName:required': { column: 'Ad', message: 'Ad boş' },
  'lastName:required': { column: 'Soyad', message: 'Soyad boş' },
  'phone:required': { column: 'Telefon', message: 'Telefon yok' },
  'phone:invalid': { column: 'Telefon', message: 'Telefon geçersiz' },
  'email:invalid': { column: 'E-posta', message: 'E-posta geçersiz' },
};

const hata = (column: string, value: string, message: string): RowError => ({ column, value, message });

/** İzin hücresinin kabul edilen yazılışları (fold sonrası). */
const EVET = new Set(['evet', 'e', 'var', 'acik', '1', 'x', 'true', 'yes']);
const HAYIR = new Set(['hayir', 'h', 'yok', 'kapali', '0', 'false', 'no']);

/** İzin hücresi: true/false, boşsa null, tanınmazsa 'hata'. */
export function izinDegeri(ham: string | undefined): boolean | null | 'hata' {
  const f = fold(ham ?? '');
  if (!f) return null;
  if (EVET.has(f)) return true;
  if (HAYIR.has(f)) return false;
  return 'hata';
}

/** Dosyadaki izin kolonları: alan adı, kayıttaki kolon, ekrandaki ad. */
const IZINLER = [
  { alan: 'smsOk', kolon: 'sms_ok', ad: 'SMS izni' },
  { alan: 'waOk', kolon: 'wa_ok', ad: 'WhatsApp izni' },
  { alan: 'emailOk', kolon: 'email_ok', ad: 'E-posta izni' },
] as const;

/** Dosya içi tekrar: aynı numara ya da aynı sicil iki satırda geçiyor mu. */
function dosyaIciTekrar(rows: SourceRow[], bidxOf: (phone: string) => Buffer): Map<string, number[]> {
  const gorulen = new Map<string, number[]>();
  const ekle = (key: string, rowNo: number) => gorulen.set(key, [...(gorulen.get(key) ?? []), rowNo]);

  for (const r of rows) {
    const n = normalizePerson(r);
    // Numara karşılaştırması kör indeksle: düz numara bellekte de anahtar olmasın.
    if (n.phone) ekle(`p:${bidxOf(n.phone).toString('hex')}`, r.rowNo);
    if (n.ref) ekle(`r:${n.ref}`, r.rowNo);
  }
  return gorulen;
}

/**
 * Fark planı. `bidxOf` telefonun kör indeksini üretir (PeopleCryptoService.phoneIndex);
 * dışarıdan geçiliyor ki çekirdek şifreleme servisine bağlı kalmasın.
 */
export function buildPlan(
  rows: SourceRow[],
  lookup: SyncLookup,
  bidxOf: (phone: string) => Buffer,
  /** entegrasyon: satırlar şirket sisteminden geliyor; o kaynaktan gelmiş kayıtlar güncellenebilir. */
  secenek: { entegrasyon?: boolean } = {},
): SyncPlan {
  const gorulen = dosyaIciTekrar(rows, bidxOf);

  const planlanan = rows.map((r): PlannedRow => {
    const n = normalizePerson(r);
    const bidx = n.phone ? bidxOf(n.phone) : null;
    const errors: RowError[] = [];
    const warnings = [...r.warnings];
    const ad = `${n.first} ${n.last}`.trim();

    // --- 1. Alan doğrulama (kural elle eklemeyle aynı) ---
    const ham: Record<string, string> = {
      firstName: r.firstName,
      lastName: r.lastName,
      phone: r.phone,
      email: r.email,
    };
    for (const [alan, kod] of Object.entries(fieldErrors(n, true))) {
      const m = ALAN_MESAJI[`${alan}:${kod}`];
      if (!m) continue;
      // Telefon hiç yazılmamışsa değer alanı boş kalır; yazıldı da geçersizse ham değer gösterilir.
      const deger = alan === 'phone' && kod === 'required' ? '' : (ham[alan] ?? '');
      errors.push(hata(m.column, deger, m.message));
    }

    // --- 2. Birim: var mı, aktif mi, kapsamda mı ---
    const birim = r.unit ? lookup.units.get(r.unit) : undefined;
    if (!r.unit) {
      errors.push(hata('Birim', r.unitRaw, r.unitRaw ? `Birim bulunamadı: '${r.unitRaw}'` : 'Birim boş'));
    } else if (!birim) {
      errors.push(hata('Birim', r.unitRaw, `Birim bulunamadı: '${r.unitRaw}'`));
    } else if (!lookup.scope.has(r.unit)) {
      errors.push(hata('Birim', r.unitRaw, 'Birim kapsamınız dışında'));
    } else if (!birim.active) {
      // Pasif birime kişi bağlanamaz; elle eklemede de aynı engel var.
      errors.push(hata('Birim', r.unitRaw, 'Birim pasif'));
    }

    // --- 3. Tür ---
    if (!r.type) {
      errors.push(hata('Tür', r.typeRaw, r.typeRaw ? `Tür tanınmadı: '${r.typeRaw}'` : 'Tür belirsiz'));
    } else if (lookup.types && !lookup.types.includes(r.type)) {
      // Kişi türü kapsamı: "yalnız bayi" yönetici çalışan yükleyemez (elle eklemedeki kuralla aynı)
      errors.push(hata('Tür', r.typeRaw, 'Bu kişi türü yetkinizin dışında'));
    }

    // --- 3b. İletişim izinleri (kolon isteğe bağlı) ---
    const izin = { smsOk: null, waOk: null, emailOk: null } as Record<(typeof IZINLER)[number]['alan'], boolean | null>;
    for (const z of IZINLER) {
      const d = izinDegeri(r[z.alan]);
      if (d === 'hata') errors.push(hata(z.ad, r[z.alan] ?? '', `İzin değeri tanınmadı: '${r[z.alan]}' (Evet / Hayır)`));
      else izin[z.alan] = d;
    }

    // --- 4. Dosya içi tekrar ---
    const tekrarAnahtarlari: { key: string | null; column: string; value: string }[] = [
      { key: bidx ? `p:${bidx.toString('hex')}` : null, column: 'Telefon', value: r.phone },
      { key: n.ref ? `r:${n.ref}` : null, column: 'Sicil / cari', value: r.externalRef },
    ];
    for (const t of tekrarAnahtarlari) {
      const satirlar = t.key ? gorulen.get(t.key) : undefined;
      if (satirlar && satirlar.length > 1) {
        errors.push(hata(t.column, t.value, `Dosyada iki kez geçiyor (satır ${satirlar.join(' ve ')})`));
      }
    }

    // --- 5. Yazım düzeltmesi uyarısı ---
    const yazilan = `${r.firstName.trim()} ${r.lastName.trim()}`.replace(/\s+/g, ' ');
    if (n.first && n.last && ad !== yazilan) {
      warnings.push(`Ad düzeltilecek: '${yazilan}' → '${ad}'`);
    }

    const sonuc = (status: PlannedRow['status'], e: RowError[] = errors): PlannedRow => ({
      rowNo: r.rowNo,
      status,
      name: ad,
      errors: e,
      warnings,
      candidates: [],
      matchId: null,
      write: null,
    });

    const yazilacak = (): RowWrite => ({
      type: r.type as PersonType,
      firstName: n.first,
      lastName: n.last,
      phone: n.phone,
      externalRef: n.ref,
      email: n.email,
      unitId: r.unit,
      group: r.group.trim(),
      ...izin,
    });

    // --- 6. Eşleşme: önce sicil / cari kod, yoksa telefon ---
    const eslesen: ExistingRow | null =
      (n.ref ? lookup.byRef.get(n.ref) : undefined) ??
      (bidx ? lookup.byPhone.get(bidx.toString('hex'))?.[0] : undefined) ??
      null;

    if (eslesen) {
      const turDisi = !!lookup.types && !eslesen.roles.some((x) => lookup.types!.includes(x));
      if (!lookup.scope.has(eslesen.unit_id) || turDisi) {
        errors.push(hata('Sicil / cari', r.externalRef || r.phone, 'Kapsamınız dışındaki bir kayıtla eşleşiyor'));
      } else if (eslesen.source === 'integration' && !secenek.entegrasyon) {
        errors.push(hata('Kaynak', '', 'Kayıt şirket sisteminden geliyor; buradan güncellenemez'));
      }
      // Çoklu rol: dosyadaki tür kişide yoksa artık HATA değil, rol EKLEME. Mağazadan
      // alışveriş yapan çalışan müşteri listesinde de geçebilmeli; kişinin birincil türü
      // korunur, yeni rol üstüne biner (uygulama adımı mevcut rolleri silmez).
      // Aşağıda `degisenler`e de yazılıyor: yalnız rolü değişen satır "değişmedi"
      // sayılıp atlanırsa rol hiç eklenmezdi.
      // Numara başkasında duruyorsa güncelleme tekillik kısıtına çarpar (persons_phone_uq).
      const sahibi = bidx
        ? lookup.byPhone.get(bidx.toString('hex'))?.find((x) => x.status === 'active' && x.id !== eslesen.id)
        : undefined;
      if (sahibi) errors.push(hata('Telefon', r.phone, 'Numara başka aktif kişide kayıtlı'));

      if (errors.length > 0) return sonuc('error');

      const adDegisti = `${eslesen.first_name} ${eslesen.last_name}` !== ad;
      const telefonDegisti = !!bidx && (!eslesen.phone_bidx || !bidx.equals(eslesen.phone_bidx));

      // Ad ve telefon BİRLİKTE değiştiyse bu artık başka biri olabilir (tasarım 7.6.4-5).
      if (adDegisti && telefonDegisti) {
        return sonuc('error', [
          hata('Ad / Telefon', '', 'Ad ve telefon birlikte değişiyor: farklı kişi gibi görünüyor'),
        ]);
      }

      const degisenler: string[] = [];
      if (adDegisti) {
        degisenler.push(`Ad değişecek: '${eslesen.first_name} ${eslesen.last_name}' → '${ad}'`);
      }
      if (eslesen.unit_id !== r.unit) {
        degisenler.push(`Birim değişecek: ${eslesen.unit_name} → ${birim?.name ?? '—'}`);
      }
      if (telefonDegisti && n.phone) {
        degisenler.push(
          `Telefon değişecek: ${maskPhone(eslesen.phone_last4) ?? '—'} → ${maskPhone(n.phone.slice(-4))}`,
        );
      }
      if (r.type && !eslesen.roles.includes(r.type)) {
        degisenler.push(`Rol eklenecek: '${r.typeRaw || r.type}'`);
      }
      if (eslesen.status === 'passive') degisenler.push('Pasif kişi aktifleştirilecek');
      if (n.ref && eslesen.external_ref !== n.ref) {
        degisenler.push(`Sicil / cari yazımı: '${eslesen.external_ref ?? '—'}' → '${n.ref}'`);
      }
      for (const z of IZINLER) {
        const yeni = izin[z.alan];
        if (yeni !== null && yeni !== eslesen[z.kolon]) {
          degisenler.push(`${z.ad} ${yeni ? 'açılacak' : 'kapanacak'}`);
        }
      }

      return {
        rowNo: r.rowNo,
        status: degisenler.length > 0 ? 'update' : 'unchanged',
        name: ad,
        errors: [],
        warnings: degisenler.length > 0 ? [...warnings, ...degisenler] : warnings,
        candidates: [],
        matchId: eslesen.id,
        // "Değişmedi" satırına da yazma değeri konur: grup üyeliği yine eklenebilir.
        write: yazilacak(),
      };
    }

    if (errors.length > 0) return sonuc('error');

    // --- 7. Olası tekrar: aynı birimde aynı adlı aktif kişi ---
    const benzer: CandidateRef[] = lookup.sameName.get(`${r.unit}|${fold(ad)}`) ?? [];
    if (benzer.length > 0) {
      return { ...sonuc('duplicate'), candidates: benzer, write: yazilacak() };
    }

    return { ...sonuc('new'), write: yazilacak() };
  });

  return { rows: planlanan, counts: sayaclar(planlanan) };
}

/** Önizlemenin üstündeki sayaçlar. "valid" = temiz geçecek satır (uyarısı bile yok). */
function sayaclar(rows: PlannedRow[]): PlanCounts {
  const uyarili = (r: PlannedRow) => (r.status === 'new' || r.status === 'update') && r.warnings.length > 0;
  return {
    valid: rows.filter((r) => (r.status === 'new' || r.status === 'update') && !uyarili(r)).length,
    warning: rows.filter(uyarili).length,
    error: rows.filter((r) => r.status === 'error').length,
    unchanged: rows.filter((r) => r.status === 'unchanged').length,
    duplicate: rows.filter((r) => r.status === 'duplicate').length,
  };
}
