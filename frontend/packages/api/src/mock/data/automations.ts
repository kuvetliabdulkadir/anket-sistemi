// Otomatik gönderim örnek verisi: olay kataloğu, "Satış sonrası memnuniyet" kuralı, 30 günlük olay günlüğü
// ve takip listesi (yalnız "iletişime geçelim mi?" sorusuna Evet diyen müşteriler, K17-a). Tamamen hayalidir.
import type { EventLogRow, EventType, FollowUpRow, RuleConfig, RulePause, RuleStatus, Secenek, SkipReason } from '../../automations';
import { units } from './org';
import { people } from './people';
import { createRandom } from './random';
import { DEFAULT_SMS } from './waves';

/** Kod + etiket: dış sistem bağlanınca bu liste oradan dolar, ekran değişmez. */
const sec = (...ciftler: [string, string][]): Secenek[] => ciftler.map(([code, label]) => ({ code, label }));

export const EVENTS: EventType[] = [
  { type: 'sale_completed', label: 'Satış tamamlandı', categories: sec(['gold', 'Altın'], ['diamond', 'Pırlanta'], ['silver', 'Gümüş'], ['watch', 'Saat']) },
  { type: 'repair_delivered', label: 'Servis/tamir teslim edildi', categories: sec(['repair', 'Tamir'], ['clean', 'Temizlik'], ['resize', 'Ölçü']) },
  { type: 'order_delivered', label: 'Sipariş teslim edildi', categories: sec(['custom', 'Özel sipariş'], ['online', 'Online sipariş']) },
  // Olay değil, kişinin tarih alanı: "işe girişten 40 gün sonra" gibi kurallar böyle kurulur.
  { type: 'employee_started', label: 'İşe başladı', categories: [], personDateField: 'hireDate' },
  { type: 'employee_anniversary', label: 'İşe giriş yıl dönümü', categories: [], personDateField: 'hireDate' },
];

/** Kurumun özel işlem türleri (Excel'den gelir); bellekte tutulur, olay sayısı yüklemede artar */
export interface CustomType { id: string; code: string; label: string; eventCount: number }
export const CUSTOM_TYPES: CustomType[] = [];
export const CUSTOM_TYPE_LIMIT = 50;
/** Hazır + özel türler (meta ve içe aktarma aynı listeyi görür) */
export const allEventTypes = (): EventType[] => [...EVENTS, ...CUSTOM_TYPES.map((c) => ({ type: c.code, label: c.label, categories: [], custom: true }))];

/** "Kime": entegrasyon bağlanınca dış sistemin kendi segmentleri de buraya eklenir. */
export const AUDIENCES: Secenek[] = sec(
  ['customer', 'Müşteri'],
  ['employee', 'Çalışan'],
  ['stakeholder', 'Bayi çalışanı'],
  ['any', 'Hepsi'],
);

/** Gecikme üst sınırı: yıl dönümü gibi kurallar için 1 yıl. */
export const DELAY_DAYS_MAX = 365;

export interface StoredRule {
  id: string;
  ownerId: string;
  status: RuleStatus;
  config: RuleConfig;
  events: EventLogRow[];
  follow: FollowUpRow[];
  createdAt: string;
  /** Duraklatma bilgisi (sunucudaki pause_reason / paused_by / paused_at). */
  pause?: RulePause | null;
}

export const defaultConfig = (): RuleConfig => ({
  name: '', surveyId: null, eventType: 'sale_completed', units: [], personType: 'customer', category: null, createMissing: true,
  delay: { kind: 'nextDay', hours: 2, days: 1, time: '10:00' }, window: { from: '09:00', to: '21:00' }, validFrom: null, validTo: null,
  frequencyDays: 30, recentDays: 7, linkDays: 7, reminder: { enabled: true, afterDays: 2 },
  smsText: DEFAULT_SMS.replace('{anket_adi} anketimize', '{bayi_adi} alışverişiniz için kısa anketimize'),
  channels: ['sms'], sendMode: 'sequential', smsTemplateId: '', waTemplateId: null, emailTemplateId: null, emailSubject: null, emailBody: null,
  followUp: { enabled: true, npsMax: 6, scaleMax: 2 },
  occurrence: null, // hepsi (K17)
});

const HOUR = 3600000;
const SKIPS: SkipReason[] = ['frequency', 'no_phone', 'recent', 'filter'];
// Yorumlar puanla uyumlu seçilir (düşük puana olumsuz, yükseğe olumlu yorum)
const BAD = ['Teslimat gecikti, bilgi verilmedi.', 'Ürün beklediğim gibi değildi.', 'Fiyatlar biraz yüksek.', null];
const GOOD = ['Satış temsilcisi çok ilgiliydi.', 'Hızlı ve özenli hizmet.', null];

const mask = (phone: string | null) => (phone ? `•• ${phone.slice(-4)}` : '—');
const dealerOf = (unitId: string) => units.find((u) => u.id === unitId)?.name ?? '';

/** Olay günlüğü: son 30 gün, günde 8–16 olay; sonuç dağılımı tohumlu */
export function seedEvents(label: string): EventLogRow[] {
  const r = createRandom(4242);
  const customers = people.filter((p) => p.type === 'customer' && p.active);
  const rows: EventLogRow[] = [];
  for (let d = 0; d < 30; d += 1) {
    const n = r.int(8, 16);
    for (let i = 0; i < n; i += 1) {
      const p = r.pick(customers);
      const at = Date.now() - d * 24 * HOUR - r.int(0, 23) * HOUR - r.int(0, 59) * 60000;
      const x = r.next();
      // Son 1 günün olayları henüz planlı/gönderilmiş; eskiler çoğunlukla dolduruldu
      const result = !p.phone ? 'skipped' : x < 0.1 ? 'skipped' : d === 0 ? 'planned' : d < 3 && x < 0.5 ? 'sent' : x < 0.62 ? 'completed' : 'sent';
      rows.push({
        id: `ev-${d}-${i}`, at: new Date(at).toISOString(), eventLabel: label,
        customer: `${p.firstName} ${p.lastName}`, phoneMasked: mask(p.phone), dealer: dealerOf(p.unitId),
        result, skipReason: result === 'skipped' ? (!p.phone ? 'no_phone' : r.pick(SKIPS)) : null,
        followUp: result === 'completed' && r.next() < 0.12,
      });
    }
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

/** Takip listesi: olay günlüğünde "Takip listesinde" işaretli dolduranlar */
export function seedFollowUps(events: EventLogRow[]): FollowUpRow[] {
  const r = createRandom(77);
  return events
    .filter((e) => e.followUp)
    .map((e, i) => {
      const nps = r.int(0, 10);
      const sat = Math.max(1, Math.min(5, Math.round(nps / 2)));
      const low = nps <= 6 || sat <= 2;
      return {
        id: `fu-${i}`, customer: e.customer, phoneMasked: e.phoneMasked, dealer: e.dealer, txDate: e.at,
        scores: [{ label: 'Tavsiye (0–10)', value: nps, max: 10 }, { label: 'Genel memnuniyet', value: sat, max: 5 }],
        comment: r.pick(low ? BAD : GOOD), low,
        status: i % 4 === 3 ? 'resolved' : i % 3 === 2 ? 'called' : 'new', note: '',
      };
    });
}

export function seedRules(): StoredRule[] {
  const events = seedEvents(EVENTS[0].label);
  return [
    {
      id: 'rule-1', ownerId: 'u-ik', status: 'active', createdAt: new Date(Date.now() - 60 * 24 * HOUR).toISOString(),
      config: { ...defaultConfig(), name: 'Satış sonrası memnuniyet', surveyId: 'srv-13' },
      events, follow: seedFollowUps(events),
    },
  ];
}
