// plan.ts testleri. Beklenen davranış ekranın sahte API'sinden alındı
// (frontend/packages/api/src/mock/handlers/importCheck.ts): aynı dosya sahte sunucuda
// nasıl değerlendiriliyorsa burada da aynı sonucu vermeli.
//
// Çekirdek saf olduğu için veritabanı gerekmez: okumalar elle kurulan SyncLookup ile,
// kör indeks de numaranın kendisinden üretilen sahte bir Buffer ile verilir.
import { describe, expect, it } from 'vitest';
import { buildPlan, izinDegeri } from './plan.js';
import type { ExistingRow, SourceRow, SyncLookup } from '../sync.types.js';

/** Sahte kör indeks: aynı numara her zaman aynı Buffer. */
const bidxOf = (phone: string): Buffer => Buffer.from(`bidx:${phone}`);

const satir = (o: Partial<SourceRow> = {}): SourceRow => ({
  rowNo: 2,
  firstName: 'Ahmet',
  lastName: 'Yılmaz',
  phone: '0532 123 45 67',
  externalRef: 'S-100',
  unit: 'u2',
  unitRaw: 'Üretim',
  type: 'employee',
  typeRaw: 'Çalışan',
  email: '',
  group: '',
  warnings: [],
  ...o,
});

const kayit = (o: Partial<ExistingRow> = {}): ExistingRow => ({
  id: 'p1',
  type: 'employee',
  roles: ['employee'],
  first_name: 'Ahmet',
  last_name: 'Yılmaz',
  external_ref: 'S-100',
  unit_id: 'u2',
  unit_name: 'Üretim',
  unit_code: 'E2EURT',
  phone_bidx: bidxOf('+905321234567'),
  phone_last4: '4567',
  source: 'excel',
  status: 'active',
  unit_path: '1.2',
  sms_ok: true,
  wa_ok: false,
  email_ok: true,
  email_enc: null,
  ...o,
});

/** Varsayılan ortam: iki aktif birim, ikisi de kapsam içinde, kayıtlı kişi yok. */
function lookup(o: Partial<SyncLookup> = {}): SyncLookup {
  return {
    units: new Map([
      ['u1', { name: 'Merkez', active: true }],
      ['u2', { name: 'Üretim', active: true }],
    ]),
    scope: new Set(['u1', 'u2']),
    byRef: new Map(),
    byPhone: new Map(),
    sameName: new Map(),
    ...o,
  };
}

/** byRef + byPhone'u tek kayıttan kurar (gerçekte depo katmanı yapıyor). */
function ile(k: ExistingRow): Partial<SyncLookup> {
  return {
    byRef: k.external_ref ? new Map([[k.external_ref, k]]) : new Map(),
    byPhone: k.phone_bidx ? new Map([[k.phone_bidx.toString('hex'), [k]]]) : new Map(),
  };
}

describe('buildPlan — eşleşme yok', () => {
  it('temiz satırı yeni kişi sayar', () => {
    const plan = buildPlan([satir()], lookup(), bidxOf);
    expect(plan.rows[0].status).toBe('new');
    expect(plan.rows[0].errors).toEqual([]);
    expect(plan.rows[0].write?.phone).toBe('+905321234567');
    expect(plan.counts).toMatchObject({ valid: 1, error: 0, warning: 0 });
  });

  it('adı Türkçe kurala göre düzeltir ve uyarı yazar', () => {
    const plan = buildPlan([satir({ firstName: 'aHMET', lastName: 'yILMAZ' })], lookup(), bidxOf);
    expect(plan.rows[0].name).toBe('Ahmet Yılmaz');
    expect(plan.rows[0].warnings[0]).toContain('Ad düzeltilecek');
    // Uyarılı satır "valid" sayılmaz, ayrı sayaçta durur.
    expect(plan.counts).toMatchObject({ valid: 0, warning: 1 });
  });

  it('boş ad, geçersiz telefon ve tanınmayan türü hata olarak işaretler', () => {
    const plan = buildPlan(
      [satir({ firstName: '', phone: '0212 123 45 67', type: '', typeRaw: 'Taşeron' })],
      lookup(),
      bidxOf,
    );
    const r = plan.rows[0];
    expect(r.status).toBe('error');
    expect(r.write).toBeNull();
    expect(r.errors.map((e) => e.message)).toEqual([
      'Ad boş',
      'Telefon geçersiz',
      "Tür tanınmadı: 'Taşeron'",
    ]);
  });

  it('telefon hiç yazılmamışsa "Telefon yok" der', () => {
    const plan = buildPlan([satir({ phone: '' })], lookup(), bidxOf);
    expect(plan.rows[0].errors).toEqual([{ column: 'Telefon', value: '', message: 'Telefon yok' }]);
  });

  it('bilinmeyen ve kapsam dışı birimi ayırt eder', () => {
    const yok = buildPlan([satir({ unit: '', unitRaw: 'Depo' })], lookup(), bidxOf);
    expect(yok.rows[0].errors[0].message).toBe("Birim bulunamadı: 'Depo'");

    const disinda = buildPlan([satir()], lookup({ scope: new Set(['u1']) }), bidxOf);
    expect(disinda.rows[0].errors[0].message).toBe('Birim kapsamınız dışında');
  });

  it('aynı numara iki satırda geçiyorsa ikisini de hatalı sayar', () => {
    const plan = buildPlan(
      [satir({ rowNo: 2, externalRef: 'S-1' }), satir({ rowNo: 5, externalRef: 'S-2' })],
      lookup(),
      bidxOf,
    );
    expect(plan.counts.error).toBe(2);
    expect(plan.rows[0].errors[0].message).toBe('Dosyada iki kez geçiyor (satır 2 ve 5)');
  });

  it('aynı birimde aynı adlı aktif kişi varsa olası tekrar der', () => {
    const aday = { id: 'p9', name: 'Ahmet Yılmaz', unit: 'Üretim', phoneLast4: '9999' };
    const plan = buildPlan(
      [satir({ externalRef: '', phone: '0533 000 00 00' })],
      lookup({ sameName: new Map([['u2|ahmet yilmaz', [aday]]]) }),
      bidxOf,
    );
    expect(plan.rows[0].status).toBe('duplicate');
    expect(plan.rows[0].candidates).toEqual([aday]);
  });
});

describe('buildPlan — eşleşen kayıt', () => {
  it('sicil ile eşleşir, değişiklikleri uyarı olarak yazar', () => {
    const plan = buildPlan([satir({ unit: 'u1', unitRaw: 'Merkez' })], lookup(ile(kayit())), bidxOf);
    const r = plan.rows[0];
    expect(r.status).toBe('update');
    expect(r.matchId).toBe('p1');
    expect(r.warnings).toEqual(['Birim değişecek: Üretim → Merkez']);
  });

  it('hiçbir alan değişmediyse dokunmaz', () => {
    const plan = buildPlan([satir()], lookup(ile(kayit())), bidxOf);
    expect(plan.rows[0].status).toBe('unchanged');
    expect(plan.rows[0].matchId).toBe('p1');
    expect(plan.counts.unchanged).toBe(1);
  });

  it('pasif kaydı aktifleştireceğini söyler', () => {
    const plan = buildPlan([satir()], lookup(ile(kayit({ status: 'passive' }))), bidxOf);
    expect(plan.rows[0].status).toBe('update');
    expect(plan.rows[0].warnings).toContain('Pasif kişi aktifleştirilecek');
  });

  it('sicil aynı ama ad ve telefon birlikte değiştiyse reddeder', () => {
    const plan = buildPlan(
      [satir({ firstName: 'Mehmet', lastName: 'Demir', phone: '0533 111 11 11' })],
      lookup(ile(kayit())),
      bidxOf,
    );
    expect(plan.rows[0].status).toBe('error');
    expect(plan.rows[0].errors[0].message).toBe(
      'Ad ve telefon birlikte değişiyor: farklı kişi gibi görünüyor',
    );
  });

  it('entegrasyondan gelen kayıt Excel ile güncellenemez', () => {
    const plan = buildPlan([satir({ unit: 'u1' })], lookup(ile(kayit({ source: 'integration' }))), bidxOf);
    expect(plan.rows[0].status).toBe('error');
    expect(plan.rows[0].errors[0].message).toBe(
      'Kayıt şirket sisteminden geliyor; buradan güncellenemez',
    );
  });

  it('dosyadaki farklı tür hata değil, rol eklemesi', () => {
    // Çoklu rol: mağazadan alışveriş yapan çalışan müşteri listesinde de geçebilir.
    // Kişinin birincil türü korunur, dosyadaki tür rol olarak eklenir.
    const plan = buildPlan(
      [satir({ type: 'customer', typeRaw: 'Müşteri' })],
      lookup(ile(kayit())),
      bidxOf,
    );
    expect(plan.rows[0].status).not.toBe('error');
    expect(plan.rows[0].warnings).toContain("Rol eklenecek: 'Müşteri'");
  });

  it('kişi türü kapsamı: izinsiz türde satır ve izinsiz türdeki kayıtla eşleşme reddedilir', () => {
    const tur = buildPlan([satir()], lookup({ types: ['customer'] }), bidxOf);
    expect(tur.rows[0].errors[0].message).toBe('Bu kişi türü yetkinizin dışında');
    const musteri = buildPlan([satir({ type: 'customer', typeRaw: 'Müşteri' })], lookup({ types: ['customer'] }), bidxOf);
    expect(musteri.rows[0].status).toBe('new');
    // Dosyada müşteri yazıyor ama eşleşen kişi yalnız çalışan: dokunulmaz
    const calisan = kayit({ roles: ['employee'] });
    const eslesme = buildPlan(
      [satir({ type: 'customer', typeRaw: 'Müşteri' })],
      lookup({ types: ['customer'], ...ile(calisan) }),
      bidxOf,
    );
    expect(eslesme.rows[0].errors[0].message).toBe('Kapsamınız dışındaki bir kayıtla eşleşiyor');
  });

  it('kapsam dışındaki bir kayıtla eşleşirse reddeder', () => {
    const disardaki = kayit({ unit_id: 'u9', unit_name: 'Bayi' });
    const plan = buildPlan([satir()], lookup({ ...ile(disardaki) }), bidxOf);
    expect(plan.rows[0].status).toBe('error');
    expect(plan.rows[0].errors[0].message).toBe('Kapsamınız dışındaki bir kayıtla eşleşiyor');
  });

  it('numara başka aktif kişideyse güncellemeyi durdurur', () => {
    const kendisi = kayit({ phone_bidx: null, phone_last4: null });
    const baskasi = kayit({ id: 'p2', external_ref: 'S-200' });
    const plan = buildPlan(
      [satir()],
      lookup({
        byRef: new Map([['S-100', kendisi]]),
        byPhone: new Map([[bidxOf('+905321234567').toString('hex'), [baskasi]]]),
      }),
      bidxOf,
    );
    expect(plan.rows[0].status).toBe('error');
    expect(plan.rows[0].errors[0].message).toBe('Numara başka aktif kişide kayıtlı');
  });

  it('sicil yoksa telefonla eşleşir', () => {
    const plan = buildPlan([satir({ externalRef: '', unit: 'u1' })], lookup(ile(kayit())), bidxOf);
    expect(plan.rows[0].matchId).toBe('p1');
    expect(plan.rows[0].status).toBe('update');
  });
});

describe('buildPlan — iletişim izinleri', () => {
  it('izin hücresini Evet/Hayır, 1/0 ve boş olarak okur', () => {
    expect(izinDegeri('Evet')).toBe(true);
    expect(izinDegeri(' HAYIR ')).toBe(false);
    expect(izinDegeri('1')).toBe(true);
    expect(izinDegeri('yok')).toBe(false);
    expect(izinDegeri('')).toBeNull();
    expect(izinDegeri(undefined)).toBeNull();
    expect(izinDegeri('belki')).toBe('hata');
  });

  it('kolon yoksa yazma değeri null: yenide varsayılan, güncellemede var olan kalır', () => {
    const plan = buildPlan([satir()], lookup(), bidxOf);
    expect(plan.rows[0].write).toMatchObject({ smsOk: null, waOk: null, emailOk: null });
  });

  it('tanınmayan izin değeri satır hatasıdır', () => {
    const plan = buildPlan([satir({ waOk: 'belki' })], lookup(), bidxOf);
    expect(plan.rows[0].status).toBe('error');
    expect(plan.rows[0].errors[0].column).toBe('WhatsApp izni');
  });

  it('eşleşen kişide değişen izni uyarı olarak yazar, aynı izin satırı değiştirmez', () => {
    const degisen = buildPlan([satir({ emailOk: 'Hayır', smsOk: 'Evet' })], lookup(ile(kayit())), bidxOf);
    expect(degisen.rows[0].status).toBe('update');
    expect(degisen.rows[0].warnings).toEqual(['E-posta izni kapanacak']);
    expect(degisen.rows[0].write).toMatchObject({ smsOk: true, emailOk: false, waOk: null });

    const ayni = buildPlan([satir({ smsOk: 'evet', waOk: 'hayır' })], lookup(ile(kayit())), bidxOf);
    expect(ayni.rows[0].status).toBe('unchanged');
  });
});
