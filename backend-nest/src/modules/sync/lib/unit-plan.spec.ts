// unit-plan.ts testleri. Çekirdek saf olduğu için veritabanı gerekmez: bütün okumalar
// elle kurulan UnitLookup ile verilir.
//
// Senaryolar gerçek bir Excel'in yapabileceklerinden seçildi: ağacı tek dosyadan kurmak,
// kodsuz birimi ada göre bulmak, üstü yanlış yazmak, zinciri kendine döndürmek.
import { describe, expect, it } from 'vitest';
import { fold } from '../../../common/text/text.js';
import { buildUnitPlan } from './unit-plan.js';
import type { ExistingUnit, SourceUnitRow, UnitLookup } from '../unit-sync.types.js';

const satir = (o: Partial<SourceUnitRow> = {}): SourceUnitRow => ({
  rowNo: 2,
  name: 'Üretim',
  code: '',
  parentRef: '',
  typeRaw: 'Departman',
  address: '',
  city: '',
  contact: '',
  warnings: [],
  ...o,
});

const birim = (o: Partial<ExistingUnit> = {}): ExistingUnit => ({
  id: 'u1',
  name: 'Merkez',
  code: 'MERKEZ',
  parent_id: null,
  path: 'merkez',
  depth: 0,
  type_id: 't1',
  status: 'active',
  address: null,
  city: null,
  contact: null,
  active_people: 0,
  active_children: 0,
  ...o,
});

/** Verilen birimlerden arama haritalarını kurar; testler yalnız birimleri saymakla uğraşsın. */
function lookup(birimler: ExistingUnit[], ekle: Partial<UnitLookup> = {}): UnitLookup {
  const all = new Map(birimler.map((u) => [u.id, u]));
  const byCode = new Map(birimler.filter((u) => u.code).map((u) => [u.code!, u]));
  // Anahtarlar çekirdeğin kullandığı `fold` ile kurulur: depo katmanı da böyle yapar.
  const byParentAndName = new Map(
    birimler.map((u) => [`${u.parent_id ?? 'KOK'}|${fold(u.name)}`, u]),
  );
  const byName = new Map<string, ExistingUnit[]>();
  for (const u of birimler) {
    byName.set(fold(u.name), [...(byName.get(fold(u.name)) ?? []), u]);
  }
  return {
    all,
    byCode,
    byParentAndName,
    byName,
    root: birimler.find((u) => u.depth === 0) ?? null,
    types: new Map([['departman', 't1'], ['şirket', 't2']]),
    scope: new Set(),
    ...ekle,
  };
}

const kok = birim();

describe('birim planı — eşleştirme', () => {
  it('kodu olan satır var olan birimle eşleşir ve değişmediyse unchanged olur', () => {
    const mevcut = birim({ id: 'u2', name: 'Üretim', code: 'URT', parent_id: 'u1', path: 'merkez.urt', depth: 1 });
    const plan = buildUnitPlan(
      [satir({ name: 'Üretim', code: 'URT', parentRef: 'MERKEZ' })],
      lookup([kok, mevcut]),
    );

    expect(plan.rows[0]!.status).toBe('unchanged');
    expect(plan.rows[0]!.matchId).toBe('u2');
    expect(plan.counts.unchanged).toBe(1);
  });

  it('kodsuz birim üst + ad ile eşleşir (kurulu sistemde kodlar boş)', () => {
    const mevcut = birim({ id: 'u3', name: 'Satış', code: null, parent_id: 'u1', path: 'merkez.u3', depth: 1 });
    const plan = buildUnitPlan([satir({ name: 'Satış', parentRef: 'Merkez' })], lookup([kok, mevcut]));

    expect(plan.rows[0]!.matchId).toBe('u3');
    expect(plan.rows[0]!.status).toBe('unchanged');
  });

  it('kodun yalnız yazılışı farklıysa değişiklik sayılmaz (kurulu sistemde kodlar küçük harf)', () => {
    const mevcut = birim({ id: 'u2', name: 'Kalite', code: 'kalite', parent_id: 'u1', path: 'merkez.kalite', depth: 1 });
    const plan = buildUnitPlan(
      [satir({ name: 'Kalite', code: 'KALITE', parentRef: 'MERKEZ' })],
      lookup([kok, mevcut]),
    );

    expect(plan.rows[0]!.status).toBe('unchanged');
  });

  it('kod dosyadaki yazılışıyla yazılır, büyük harfe çevrilmez', () => {
    const plan = buildUnitPlan([satir({ name: 'Lojistik', code: 'loj-1', parentRef: 'Merkez' })], lookup([kok]));

    expect(plan.rows[0]!.write?.code).toBe('loj-1');
  });

  it('adı değişen birim update olur, yeni ad write içinde gelir', () => {
    const mevcut = birim({ id: 'u2', name: 'Uretim', code: 'URT', parent_id: 'u1', path: 'merkez.urt', depth: 1 });
    const plan = buildUnitPlan(
      [satir({ name: 'Üretim Müdürlüğü', code: 'URT', parentRef: 'MERKEZ' })],
      lookup([kok, mevcut]),
    );

    expect(plan.rows[0]!.status).toBe('update');
    expect(plan.rows[0]!.write?.name).toBe('Üretim Müdürlüğü');
  });

  it('üstü dosyada geçen satır, o satır var olan birimle eşleşiyorsa onun altına yazılır', () => {
    const uretim = birim({ id: 'u2', name: 'Üretim', code: 'URT', parent_id: 'u1', path: 'merkez.urt', depth: 1 });
    const plan = buildUnitPlan(
      [
        satir({ rowNo: 2, name: 'Üretim', code: 'URT', parentRef: 'MERKEZ' }),
        satir({ rowNo: 3, name: 'Yeni Atölye', code: 'ATL', parentRef: 'URT' }),
      ],
      lookup([kok, uretim]),
    );

    expect(plan.rows[1]!.write?.parentId).toBe('u2');
    expect(plan.rows[1]!.write?.parentRowNo).toBeNull();
  });

  it('üstü de dosyada geçen var olan birim ikinci kez yazılmaz (unchanged kalır)', () => {
    const uretim = birim({ id: 'u2', name: 'Üretim', code: 'URT', parent_id: 'u1', path: 'merkez.urt', depth: 1 });
    const kalite = birim({ id: 'u3', name: 'Kalite', code: null, parent_id: 'u2', path: 'merkez.urt.u3', depth: 2 });
    const plan = buildUnitPlan(
      [
        satir({ rowNo: 2, name: 'Üretim', code: 'URT', parentRef: 'MERKEZ' }),
        satir({ rowNo: 3, name: 'Kalite', parentRef: 'URT' }),
      ],
      lookup([kok, uretim, kalite]),
    );

    expect(plan.rows[1]!.status).toBe('unchanged');
    expect(plan.rows[1]!.matchId).toBe('u3');
  });

  it('eşleşmeyen satır yeni birimdir', () => {
    const plan = buildUnitPlan([satir({ name: 'Lojistik', parentRef: 'Merkez' })], lookup([kok]));

    expect(plan.rows[0]!.status).toBe('new');
    expect(plan.rows[0]!.write?.parentId).toBe('u1');
    expect(plan.counts.valid).toBe(1);
  });

  it('pasif birim dosyada geçiyorsa güncelleme sayılır (yeniden açılacak)', () => {
    const mevcut = birim({ id: 'u4', name: 'Kapalı', code: 'KPL', parent_id: 'u1', path: 'merkez.kpl', depth: 1, status: 'passive' });
    const plan = buildUnitPlan([satir({ name: 'Kapalı', code: 'KPL', parentRef: 'MERKEZ' })], lookup([kok, mevcut]));

    expect(plan.rows[0]!.status).toBe('update');
  });
});

describe('birim planı — ağacı dosyadan kurma', () => {
  it('üst birim dosyadaki başka bir satır olabilir', () => {
    const plan = buildUnitPlan(
      [
        satir({ rowNo: 2, name: 'Bölge A', code: 'BLG', parentRef: 'MERKEZ' }),
        satir({ rowNo: 3, name: 'Tesis 1', code: 'TSS', parentRef: 'BLG' }),
      ],
      lookup([kok]),
    );

    expect(plan.rows[0]!.status).toBe('new');
    expect(plan.rows[1]!.status).toBe('new');
    // Üst henüz yok: kimliği değil, satır numarası taşınır.
    expect(plan.rows[1]!.write?.parentRowNo).toBe(2);
    expect(plan.rows[1]!.write?.parentId).toBeNull();
  });

  it('üst satır dosyada sonra gelse de bağlanır (sıra önemli değil)', () => {
    const plan = buildUnitPlan(
      [
        satir({ rowNo: 2, name: 'Tesis 1', code: 'TSS', parentRef: 'BLG' }),
        satir({ rowNo: 3, name: 'Bölge A', code: 'BLG', parentRef: 'MERKEZ' }),
      ],
      lookup([kok]),
    );

    expect(plan.rows[0]!.write?.parentRowNo).toBe(3);
    expect(plan.rows[0]!.errors).toHaveLength(0);
  });

  it('üstü boş satır kök birime bağlanır', () => {
    const plan = buildUnitPlan([satir({ name: 'Yeni Şube' })], lookup([kok]));

    expect(plan.rows[0]!.write?.parentId).toBe('u1');
  });
});

describe('birim planı — hatalar', () => {
  it('bilinmeyen üst birim satırı hatalı yapar', () => {
    const plan = buildUnitPlan([satir({ name: 'Lojistik', parentRef: 'Olmayan Birim' })], lookup([kok]));

    expect(plan.rows[0]!.status).toBe('error');
    expect(plan.rows[0]!.errors[0]!.message).toBe('Bilinmeyen üst birim');
  });

  it('bilinmeyen tür satırı hatalı yapar', () => {
    const plan = buildUnitPlan([satir({ name: 'Lojistik', typeRaw: 'Takım' })], lookup([kok]));

    expect(plan.rows[0]!.errors[0]!.message).toBe('Bilinmeyen birim türü');
  });

  it('yeni birimde tür boş olamaz', () => {
    const plan = buildUnitPlan([satir({ name: 'Lojistik', typeRaw: '' })], lookup([kok]));

    expect(plan.rows[0]!.errors[0]!.message).toBe('Tür boş');
  });

  it('adı boş satır hatalıdır', () => {
    const plan = buildUnitPlan([satir({ name: '   ' })], lookup([kok]));

    expect(plan.rows[0]!.status).toBe('error');
    expect(plan.rows[0]!.errors[0]!.message).toBe('Birim adı boş');
  });

  it('aynı kod iki satırda geçerse ikisi de tekrar sayılır', () => {
    const plan = buildUnitPlan(
      [
        satir({ rowNo: 2, name: 'Bölge A', code: 'BLG', parentRef: 'MERKEZ' }),
        satir({ rowNo: 3, name: 'Bölge B', code: 'BLG', parentRef: 'MERKEZ' }),
      ],
      lookup([kok]),
    );

    expect(plan.rows.map((r) => r.status)).toEqual(['duplicate', 'duplicate']);
    expect(plan.counts.duplicate).toBe(2);
  });

  it('üst zinciri kendine dönerse satırlar hatalıdır', () => {
    const plan = buildUnitPlan(
      [
        satir({ rowNo: 2, name: 'A', code: 'A', parentRef: 'B' }),
        satir({ rowNo: 3, name: 'B', code: 'B', parentRef: 'A' }),
      ],
      lookup([kok]),
    );

    expect(plan.rows.every((r) => r.status === 'error')).toBe(true);
    expect(plan.rows[0]!.errors[0]!.message).toBe('Üst birim zinciri kendine dönüyor');
  });

  it('altı kademeden derin ağaç reddedilir', () => {
    // Kök 1. kademe; dosya beş kademe daha ekliyor, sonuncusu 7. kademeye düşer.
    const rows = ['A', 'B', 'C', 'D', 'E', 'F'].map((ad, i) =>
      satir({ rowNo: i + 2, name: ad, code: ad, parentRef: i === 0 ? 'MERKEZ' : String.fromCharCode(64 + i) }),
    );
    const plan = buildUnitPlan(rows, lookup([kok]));

    expect(plan.rows.slice(0, 5).every((r) => r.status === 'new')).toBe(true);
    expect(plan.rows[5]!.status).toBe('error');
    expect(plan.rows[5]!.errors[0]!.message).toContain('kademeden derin olamaz');
  });

  it('kapsam dışı birime dokunulamaz', () => {
    const disarida = birim({ id: 'u9', name: 'Uzak', code: 'UZK', parent_id: 'u1', path: 'merkez.uzk', depth: 1 });
    const plan = buildUnitPlan(
      [satir({ name: 'Uzak', code: 'UZK', parentRef: 'MERKEZ' })],
      lookup([kok, disarida], { scope: new Set(['u1']) }),
    );

    expect(plan.rows[0]!.status).toBe('error');
    expect(plan.rows[0]!.errors[0]!.message).toContain('kapsamınızın dışında');
  });
});
