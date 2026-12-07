// Otomatik gönderim kurallarının saf kısmı (Faz 3 / 3.11): katalog, varsayılanlar, doğrulama,
// gönderim zamanı, çakışma. Sözleşme: frontend/packages/api/src/automations.ts. Birim testli.
import { epostaMetniHatasi } from '../../messaging/lib/email-override.js';
import { tanimsizBul } from '../../messaging/lib/placeholders.js';

/** Olay kataloğu. Şimdilik yalnız Excel ile içe aktarılan olaylar; kişinin tarih alanına dayalı
 *  olaylar (işe başladı, yıl dönümü) Kişiler'de işe giriş tarihi alanı olmadığı için yok. */
export const OLAYLAR = [
  {
    type: 'sale_completed',
    label: 'Satış tamamlandı',
    categories: [
      { code: 'gold', label: 'Altın' },
      { code: 'diamond', label: 'Pırlanta' },
      { code: 'silver', label: 'Gümüş' },
      { code: 'watch', label: 'Saat' },
    ],
    personDateField: null,
  },
  {
    type: 'repair_delivered',
    label: 'Servis/tamir teslim edildi',
    categories: [
      { code: 'repair', label: 'Tamir' },
      { code: 'clean', label: 'Temizlik' },
      { code: 'resize', label: 'Ölçü' },
    ],
    personDateField: null,
  },
  {
    type: 'order_delivered',
    label: 'Sipariş teslim edildi',
    categories: [
      { code: 'custom', label: 'Özel sipariş' },
      { code: 'online', label: 'Online sipariş' },
    ],
    personDateField: null,
  },
] as const;

/** Olay türü bilgisi (hazır ya da kuruma özel). Özel türün işlem türü (categories) hep boştur. */
export interface OlayTuru {
  type: string;
  label: string;
  categories: readonly { code: string; label: string }[];
  custom?: boolean;
}

export const KITLELER = [
  { code: 'customer', label: 'Müşteri' },
  { code: 'employee', label: 'Çalışan' },
  { code: 'stakeholder', label: 'Bayi çalışanı' },
  { code: 'any', label: 'Hepsi' },
] as const;

export const SINIRLAR = { delayDaysMax: 365 } as const;

export type KuralKanali = 'sms' | 'whatsapp' | 'email';
const KANALLAR: readonly string[] = ['sms', 'whatsapp', 'email'];

export interface RuleConfig {
  name: string;
  surveyId: string | null;
  eventType: string;
  units: string[];
  personType: string;
  category: string | null;
  createMissing: boolean;
  delay: {
    kind: 'hours' | 'nextDay' | 'days';
    hours: number;
    days: number;
    time: string;
  };
  window: { from: string; to: string } | null;
  validFrom: string | null;
  validTo: string | null;
  frequencyDays: number | null;
  recentDays: number | null;
  linkDays: number;
  reminder: { enabled: boolean; afterDays: number };
  smsText: string;
  /** Kanallar; sıra = gönderim sırası (planlı gönderimle aynı). */
  channels: KuralKanali[];
  sendMode: 'sequential' | 'all';
  /** UI şablon seçimi; yalnız saklanır ('' olabilir) */
  smsTemplateId: string;
  waTemplateId: string | null;
  emailTemplateId: string | null;
  /** Bu kuralda şablon yerine kullanılacak e-posta metni (yalnız e-posta kanalıyla; ikisi birlikte) */
  emailSubject: string | null;
  emailBody: string | null;
  followUp: { enabled: boolean; npsMax: number; scaleMax: number };
  /**
   * Olayın kişideki kaçıncı tekrarı (K17): null = hepsi. min/max dahil (max null = üst sınır yok).
   * withinDays: yalnız son N gün içindeki önceki olaylar sayılır; sameCategory: yalnız aynı işlem türü.
   * Ör. yalnız ilk alışveriş {min:1,max:1}; tekrar edenler {min:2,max:null}.
   */
  occurrence: {
    min: number;
    max: number | null;
    withinDays: number | null;
    sameCategory: boolean;
  } | null;
}

export function varsayilanKural(): RuleConfig {
  return {
    name: '',
    surveyId: null,
    eventType: 'sale_completed',
    units: [],
    personType: 'customer',
    category: null,
    createMissing: true,
    delay: { kind: 'nextDay', hours: 2, days: 1, time: '10:00' },
    window: { from: '09:00', to: '21:00' },
    validFrom: null,
    validTo: null,
    frequencyDays: 30,
    recentDays: 7,
    linkDays: 7,
    reminder: { enabled: true, afterDays: 2 },
    smsText:
      'Merhaba {ad}, alışverişiniz için kısa anketimize katılır mısınız? {link}',
    channels: ['sms'],
    sendMode: 'sequential',
    smsTemplateId: '',
    waTemplateId: null,
    emailTemplateId: null,
    emailSubject: null,
    emailBody: null,
    followUp: { enabled: true, npsMax: 6, scaleMax: 2 },
    occurrence: null,
  };
}

/** Kayıtlı ya da gelen config'i güncel biçime getirir: eski kayıtta yeni alanlar yok, `whatsapp` atılır. */
export function kuralNormalle(ham: RuleConfig): RuleConfig {
  const c = { ...ham } as RuleConfig & { whatsapp?: unknown };
  delete c.whatsapp;
  return {
    ...c,
    channels: c.channels === undefined ? ['sms'] : c.channels,
    sendMode: c.sendMode ?? 'sequential',
    smsTemplateId: c.smsTemplateId ?? '',
    waTemplateId: c.waTemplateId ?? null,
    emailTemplateId: c.emailTemplateId ?? null,
    emailSubject: c.emailSubject ?? null,
    emailBody: c.emailBody ?? null,
  };
}

const SAAT = /^([01]\d|2[0-3]):[0-5]\d$/;
const tamSayi = (v: unknown, en: number, cok: number) =>
  Number.isInteger(v) && (v as number) >= en && (v as number) <= cok;

/**
 * Biçim ve aralık denetimi; ilk hatalı alan → kod. Etkinleştirmede ayrıca anket yayında olmalı ve
 * metinde {link} bulunmalı (bunlar serviste/burada `etkin` ile). Sahte API'deki sıra: ad → anket → metin.
 * `ozelKodlar`: kurumun özel olay türü kodları (işlem türü yoktur, category verilirse hata).
 * `waSablonVar`: kurumda onaylı WhatsApp şablonu var mı (serviste sorgulanır; WhatsApp seçiliyse bakılır).
 * `alanKodlari`: kurumun mesaja açık olay alanı kodları (metinde {f_…} yer tutucusu için).
 */
export function kuralHatasi(
  c: RuleConfig,
  etkin: boolean,
  ozelKodlar: readonly string[] = [],
  waSablonVar = true,
  alanKodlari: readonly string[] = [],
): Record<string, string> | null {
  if (!c.name?.trim() || c.name.trim().length > 80) return { name: 'required' };
  const hazir = OLAYLAR.find((o) => o.type === c.eventType);
  if (!hazir && !ozelKodlar.includes(c.eventType))
    return { eventType: 'unknown' };
  if (!KITLELER.some((k) => k.code === c.personType))
    return { personType: 'unknown' };
  if (
    c.category &&
    !(hazir?.categories ?? []).some((k) => k.code === c.category)
  ) {
    return { category: 'unknown' };
  }
  const g = c.delay;
  if (
    !g ||
    !['hours', 'nextDay', 'days'].includes(g.kind) ||
    !SAAT.test(g.time)
  )
    return { delay: 'range' };
  if (g.kind === 'hours' && !tamSayi(g.hours, 1, 72)) return { delay: 'range' };
  if (g.kind === 'days' && !tamSayi(g.days, 1, SINIRLAR.delayDaysMax))
    return { delay: 'range' };
  if (
    c.window &&
    (!SAAT.test(c.window.from) ||
      !SAAT.test(c.window.to) ||
      c.window.from >= c.window.to)
  ) {
    return { window: 'range' };
  }
  if (c.frequencyDays !== null && !tamSayi(c.frequencyDays, 1, 365))
    return { frequencyDays: 'range' };
  if (c.recentDays !== null && !tamSayi(c.recentDays, 1, 90))
    return { recentDays: 'range' };
  if (!tamSayi(c.linkDays, 1, 30)) return { linkDays: 'range' };
  if (c.reminder?.enabled && !tamSayi(c.reminder.afterDays, 1, 7))
    return { reminder: 'range' };
  if (c.reminder?.enabled && c.reminder.afterDays >= c.linkDays)
    return { reminder: 'range' };
  if ((c.smsText ?? '').length > 1000) return { smsText: 'tooLong' };
  const o = c.occurrence;
  if (o) {
    const ok =
      typeof o === 'object' &&
      tamSayi(o.min, 1, 1000) &&
      (o.max === null || (tamSayi(o.max, 1, 1000) && o.max >= o.min)) &&
      (o.withinDays === null || tamSayi(o.withinDays, 1, 3650)) &&
      typeof o.sameCategory === 'boolean';
    if (!ok) return { occurrence: 'range' };
  }
  if (
    !Array.isArray(c.channels) ||
    !c.channels.length ||
    c.channels.some((k) => !KANALLAR.includes(k)) ||
    new Set(c.channels).size !== c.channels.length
  )
    return { channels: 'channelRequired' };
  if (c.sendMode !== 'sequential' && c.sendMode !== 'all')
    return { sendMode: 'invalid' };
  if (c.channels.includes('whatsapp') && !waSablonVar)
    return { waTemplateId: 'waNoTemplate' };
  // E-posta metni yalnız e-posta kanalı seçiliyse denetlenir (aksi halde yok sayılır; planlı gönderimle aynı kural)
  if (c.channels.includes('email')) {
    const epHata = epostaMetniHatasi(
      c.emailSubject,
      c.emailBody,
      alanKodlari,
    );
    if (epHata) return epHata;
  }
  // SMS metninde tanınmayan yer tutucu reddedilir (e-postayla aynı kaynak); metin yalnız SMS kanalında zorunlu
  if (c.channels.includes('sms') && c.smsText) {
    const t = tanimsizBul(c.smsText, alanKodlari);
    if (t) return { smsText: `unknownPlaceholder:${t}` };
  }
  if (etkin && c.channels.includes('sms') && !c.smsText?.includes('{link}'))
    return { smsText: 'link' };
  return null;
}

/** Türkiye 2016'dan beri sabit UTC+3 (yaz saati yok). */
const TR_MS = 3 * 3_600_000;
const trGun = (t: Date) =>
  new Date(t.getTime() + TR_MS).toISOString().slice(0, 10);
const trSaat = (t: Date) =>
  new Date(t.getTime() + TR_MS).toISOString().slice(11, 16);
const trAn = (gun: string, saat: string) =>
  new Date(`${gun}T${saat}:00.000Z`).getTime() - TR_MS;
const gunEkle = (gun: string, n: number) =>
  new Date(Date.parse(`${gun}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);

/**
 * Davetin gideceği an: olay anına gecikme uygulanır; geçmişte kalırsa şimdi; saat penceresi
 * dışındaysa pencerenin başına kayar (gece SMS gitmez: pencereden sonra → ertesi gün başında).
 */
export function gonderimAni(
  olay: Date,
  c: Pick<RuleConfig, 'delay' | 'window'>,
  simdi: Date,
): Date {
  let t: number;
  if (c.delay.kind === 'hours') t = olay.getTime() + c.delay.hours * 3_600_000;
  else
    t = trAn(
      gunEkle(trGun(olay), c.delay.kind === 'nextDay' ? 1 : c.delay.days),
      c.delay.time,
    );
  t = Math.max(t, simdi.getTime());
  if (!c.window) return new Date(t);
  const an = new Date(t);
  const saat = trSaat(an);
  if (saat < c.window.from) return new Date(trAn(trGun(an), c.window.from));
  if (saat >= c.window.to)
    return new Date(trAn(gunEkle(trGun(an), 1), c.window.from));
  return an;
}

/** Olay tarihi kuralın geçerlilik aralığında mı (YYYY-AA-GG, iki uç dahil). */
/** Kişinin bu olaydaki sırası (önceki olay sayısı + 1) kuralın aralığına uyuyor mu. */
export function siraUygun(
  onceki: number,
  o: RuleConfig['occurrence'],
): boolean {
  if (!o) return true;
  const sira = onceki + 1;
  return sira >= o.min && (o.max === null || sira <= o.max);
}

export function gecerliMi(
  olayGunu: string,
  c: Pick<RuleConfig, 'validFrom' | 'validTo'>,
): boolean {
  return (
    (!c.validFrom || olayGunu >= c.validFrom) &&
    (!c.validTo || olayGunu <= c.validTo)
  );
}

/** Çakışma: aynı sahibin aynı olaya bakan BAŞKA etkin kuralı, birim kapsamı kesişiyorsa (boş = hepsi). */
export function cakisiyor(
  r: {
    id: string;
    status: string;
    eventType: string;
    units: readonly string[];
  },
  digerleri: readonly {
    id: string;
    status: string;
    eventType: string;
    units: readonly string[];
  }[],
): boolean {
  if (r.status !== 'active') return false;
  return digerleri.some(
    (x) =>
      x.id !== r.id &&
      x.status === 'active' &&
      x.eventType === r.eventType &&
      (!x.units.length ||
        !r.units.length ||
        x.units.some((u) => r.units.includes(u))),
  );
}
