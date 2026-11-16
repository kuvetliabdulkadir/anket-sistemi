// ~200 hayali kişi (çalışan, müşteri, paydaş). Gerçek kişi verisi DEĞİLDİR.
// Telefonlar kullanılmayan +90 555 000 xx xx aralığındadır. Paydaşlar bayi çalışanlarıdır (bayi birimine bağlı).
import { createRandom } from './random';
import { units } from './org';

export interface MockPerson {
  id: string;
  firstName: string;
  lastName: string;
  type: 'employee' | 'customer' | 'stakeholder';
  /** Çoklu rol; verilmezse `[type]` sayılır (sahte veri planın 12. adımında çoklanacak). */
  roles?: string[];
  unitId: string;
  phone: string | null; // +905550000123; birkaç kişide yok (gönderimde "telefonu yok" uyarısı)
  externalRef: string; // sicil no / cari kod
  /** Sahte gönderim sihirbazının "panel hesabı var mı" sütunu için iç veri; sözleşmede YOK. */
  portalSub: string | null;
  source: 'manual' | 'excel' | 'integration';
  smsOk: boolean;
  whatsappOk: boolean;
  email: string | null;
  active: boolean;
  updatedAt: string;
  version: number; // aynı anda düzenleme kontrolü
}

const FIRST = ['Ahmet', 'Mehmet', 'Ayşe', 'Fatma', 'Mustafa', 'Zeynep', 'Emre', 'Elif', 'Can', 'Selin',
  'Burak', 'Merve', 'Hakan', 'Gizem', 'Murat', 'Esra', 'Oğuz', 'Şule', 'İlker', 'Gülşen', 'Cem', 'Derya'];
const LAST = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Yıldız', 'Öztürk', 'Aydın', 'Arslan', 'Doğan',
  'Kılıç', 'Aslan', 'Çetin', 'Koç', 'Kurt', 'Özdemir', 'Şimşek', 'Polat', 'Erdoğan', 'Güneş'];

const rnd = createRandom(20261023);
const employeeUnits = units.filter((u) => u.type === 'department').map((u) => u.id);
const dealerUnits = units.filter((u) => u.type === 'dealer').map((u) => u.id);

export const people: MockPerson[] = Array.from({ length: 200 }, (_, i) => {
  // %65 çalışan, %30 müşteri, %5 paydaş
  const r = rnd.next();
  const type: MockPerson['type'] = r < 0.65 ? 'employee' : r < 0.95 ? 'customer' : 'stakeholder';
  const n = String(i + 1).padStart(3, '0');
  return {
    id: `p${i + 1}`,
    firstName: rnd.pick(FIRST),
    lastName: rnd.pick(LAST),
    type,
    unitId: type === 'employee' ? rnd.pick(employeeUnits) : rnd.pick(dealerUnits),
    phone: i % 29 === 11 ? null : `+90555000${n.padStart(4, '0')}`,
    externalRef: type === 'customer' ? `C-${n}` : `S-${n}`,
    portalSub: type === 'employee' ? `portal-${n}` : null,
    // Çalışanların bir kısmı entegrasyondan gelir (kimlik alanları kilitli), kalanı Excel ile yüklenmiş
    source: type === 'employee' && i % 3 === 0 ? 'integration' : rnd.pick(['excel', 'manual'] as const),
    smsOk: rnd.next() > 0.03,
    whatsappOk: false,
    email: null,
    active: rnd.next() > 0.04,
    updatedAt: new Date(Date.now() - (i % 60) * 86400000).toISOString(),
    version: 1,
  };
});
