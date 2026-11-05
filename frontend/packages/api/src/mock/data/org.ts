// Hayali organizasyon ağacı (tasarım 11.2): merkez, binalar, departmanlar, bölgeler, bayiler.
// Gerçek şirket verisi DEĞİLDİR.
import type { UnitType } from '../../units';

/** Birim türleri (Birimler ekranında eklenip yeniden adlandırılabilir); kimlikler değişmez */
export const unitTypes: UnitType[] = [
  { id: 'company', name: 'Şirket', icon: 'briefcase', dealerLike: false },
  { id: 'building', name: 'Bina', icon: 'building', dealerLike: false },
  { id: 'plant', name: 'Tesis', icon: 'factory', dealerLike: false },
  { id: 'department', name: 'Departman', icon: 'folder', dealerLike: false },
  { id: 'region', name: 'Bölge', icon: 'map', dealerLike: false },
  { id: 'dealer', name: 'Bayi', icon: 'store', dealerLike: true },
];

export interface MockUnit {
  id: string;
  name: string;
  type: string; // birim türü kimliği (unitTypes)
  parentId: string | null;
  code: string;
  active: boolean;
  address: string;
  city: string;
  contact: string;
}

type Seed = Pick<MockUnit, 'id' | 'name' | 'type' | 'parentId' | 'code'>;

const seed: Seed[] = [
  { id: 'u1', name: 'Özbağ Kuyumculuk', type: 'company', parentId: null, code: 'OZB' },
  { id: 'u2', name: 'Merkez', type: 'building', parentId: 'u1', code: 'MRK' },
  { id: 'u3', name: 'Yönetim Binası', type: 'building', parentId: 'u2', code: 'YON' },
  { id: 'u4', name: 'Üretim Tesisi', type: 'plant', parentId: 'u2', code: 'URT' },
  { id: 'u5', name: 'Döküm', type: 'department', parentId: 'u4', code: 'DKM' },
  { id: 'u6', name: 'Cila', type: 'department', parentId: 'u4', code: 'CLA' },
  { id: 'u7', name: 'Kalite', type: 'department', parentId: 'u4', code: 'KLT' },
  { id: 'u8', name: 'İnsan Kaynakları', type: 'department', parentId: 'u3', code: 'IK' },
  { id: 'u9', name: 'Muhasebe', type: 'department', parentId: 'u3', code: 'MUH' },
  { id: 'u10', name: 'Satış', type: 'department', parentId: 'u3', code: 'SAT' },
  { id: 'u11', name: 'Bilgi İşlem', type: 'department', parentId: 'u3', code: 'BIT' },
  { id: 'u12', name: 'Lojistik', type: 'department', parentId: 'u3', code: 'LOJ' },
  { id: 'u13', name: 'Tasarım', type: 'department', parentId: 'u4', code: 'TSR' },
  { id: 'u20', name: 'Bayiler', type: 'building', parentId: 'u1', code: 'BAY' },
  { id: 'u21', name: 'Marmara Bölgesi', type: 'region', parentId: 'u20', code: 'MAR' },
  { id: 'u22', name: 'Ege Bölgesi', type: 'region', parentId: 'u20', code: 'EGE' },
  { id: 'u23', name: 'İç Anadolu Bölgesi', type: 'region', parentId: 'u20', code: 'ICA' },
  { id: 'u31', name: 'Kadıköy Bayi', type: 'dealer', parentId: 'u21', code: 'B-KDK' },
  { id: 'u32', name: 'Bakırköy Bayi', type: 'dealer', parentId: 'u21', code: 'B-BKK' },
  { id: 'u33', name: 'Bursa Bayi', type: 'dealer', parentId: 'u21', code: 'B-BRS' },
  { id: 'u34', name: 'Alsancak Bayi', type: 'dealer', parentId: 'u22', code: 'B-ALS' },
  { id: 'u35', name: 'Denizli Bayi', type: 'dealer', parentId: 'u22', code: 'B-DNZ' },
  { id: 'u36', name: 'Kızılay Bayi', type: 'dealer', parentId: 'u23', code: 'B-KZL' },
  { id: 'u37', name: 'Konya Bayi', type: 'dealer', parentId: 'u23', code: 'B-KNY' },
  { id: 'u38', name: 'Eskişehir Bayi', type: 'dealer', parentId: 'u23', code: 'B-ESK' },
];

const CITY: Record<string, string> = { u31: 'İstanbul', u32: 'İstanbul', u33: 'Bursa', u34: 'İzmir', u35: 'Denizli', u36: 'Ankara', u37: 'Konya', u38: 'Eskişehir' };

export const units: MockUnit[] = seed.map((u) => ({ ...u, active: true, address: '', city: CITY[u.id] ?? '', contact: '' }));

/** Birim değişiklik geçmişi (yeniden adlandırma, taşıma, pasife alma) */
export const unitHistory = new Map<string, { at: string; by: string; text: string }[]>([
  ['u4', [{ at: '2026-03-12T09:30:00.000Z', by: 'Abdulkadir K.', text: '"Fabrika" → "Üretim Tesisi"' }]],
]);
