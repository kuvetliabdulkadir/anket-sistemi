// Gönderim sihirbazının durumu: tek nesne, adımlar bunu okur/değiştirir. Taslak olarak aynen saklanır.
// Doğrulama adım adım yapılır; son adımdaki engeller (eşik, ulaşılamayan) sunucuda da tekrar kontrol edilir.
import type { AudiencePreview, AudienceSpec, Cadence, Channel, Me, Permission, PrivacyMode, WaveBody, WizardMeta, WizardSurvey } from '@anket/api';
import { can } from '../../auth';
import { unknownError, unknownVars, type KnownFn } from '../../lib/placeholders';

export const STEPS = ['survey', 'audience', 'channel', 'schedule', 'review'] as const;
export type StepKey = (typeof STEPS)[number];

export interface WizardState {
  surveyId: string | null;
  name: string;
  audience: AudienceSpec;
  /** Seçilen kanallar ÖNCELİK SIRASIYLA (ilk eleman ilk denenir; çok kanallı 27 Kasım) */
  channels: Channel[];
  /** sequential: kişiye tek mesaj, sıradaki uygun kanal · all: uygun her kanal. Eski taslakta yok → sequential */
  sendMode?: 'sequential' | 'all';
  /** Kanal başına davet şablonu ('' = kurum varsayılanı / yerleşik metin). Eski taslakta yok. */
  waTemplateId?: string;
  emailTemplateId?: string;
  /** Bu gönderim için elle değiştirilmiş e-posta metni; ikisi birlikte dolu/boş (boş = şablon). Eski taslakta yok. */
  emailSubject?: string | null;
  emailBody?: string | null;
  smsTemplateId: string;
  smsText: string;
  startMode: 'now' | 'later';
  startAt: string; // tarih-saat kutusu biçimi: YYYY-AA-GGTSS:DD (yerel saat)
  endAt: string;
  reminder: { enabled: boolean; everyDays: number; maxCount: number; templateId: string };
  privacy: PrivacyMode;
  singleDevice: boolean;
  takeover: 'sms' | 'none';
  ack: boolean; // anonimde "mod değiştirilemez" onayı
  /** Tekrarla (Faz 6): açıksa gönderim yerine tekrarlama tanımı açılır. Eski taslakta yok → repeatOf() */
  repeat?: Repeat;
  names: Record<string, string>; // seçilen/hariç tutulan kişilerin adları (yalnız ekranda; sunucuya gitmez)
}

export interface Repeat {
  on: boolean;
  cadence: Cadence;
  everyWeeks: number;
  /** bitiş: yok / tarihe kadar / N dönem */
  end: 'none' | 'date' | 'count';
  endsOn: string; // YYYY-MM-DD
  maxRuns: number;
}

export const defaultRepeat = (): Repeat => ({ on: false, cadence: 'quarterly', everyWeeks: 4, end: 'none', endsOn: '', maxRuns: 4 });
/** Eski taslaklarda tekrar alanı yok: varsayılanla oku */
export const repeatOf = (s: WizardState): Repeat => s.repeat ?? defaultRepeat();

/** İki dönem arasındaki en kısa gün (sunucudaki enKisaAralik ile aynı): açık kalma süresi bundan kısa olmalı */
export function minInterval(r: Pick<Repeat, 'cadence' | 'everyWeeks'>): number {
  if (r.cadence === 'weeks') return 7 * r.everyWeeks;
  return { monthly: 28, quarterly: 89, semiannual: 181, yearly: 365 }[r.cadence];
}

export const emptyAudience = (): AudienceSpec => ({
  people: [], groups: [], units: [], withChildren: true, dealers: [], dealerMode: 'customers',
  everyone: false, types: [], excludePeople: [], excludeGroups: [],
});

const pad = (n: number) => String(n).padStart(2, '0');
/** Date → tarih-saat kutusu değeri (yerel) */
export function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : '');

/**
 * Kanal kullanılabilir mi; değilse sebebi. Yetki önce bakılır (ayarı bu kullanıcı düzeltemez).
 * Sunucu da denetler: planlı gönderimde 403, otomatik kuralda 403 CHANNEL_NOT_ALLOWED.
 */
export type KanalDurumu = 'ok' | 'perm' | 'provider';
export function kanalDurumlari(meta: WizardMeta, me: Me | undefined): Record<Channel, KanalDurumu> {
  const d = (izin: Permission, ayarli: boolean): KanalDurumu => (!can(me, izin) ? 'perm' : !ayarli ? 'provider' : 'ok');
  return {
    sms: d('channel.sms', meta.features.smsProvider),
    whatsapp: d('channel.whatsapp', meta.features.whatsapp),
    email: d('channel.email', meta.features.email),
  };
}
/** Kullanılamayan kanalları seçimden çıkarır (taslaktan / varsayılandan gelen) */
export const kullanilabilir = (kanallar: readonly Channel[], durum: Record<Channel, KanalDurumu>) =>
  kanallar.filter((c) => durum[c] === 'ok');

export function initialState(meta: WizardMeta, durum: Record<Channel, KanalDurumu>): WizardState {
  const tomorrow = new Date(Date.now() + 86400000);
  tomorrow.setHours(9, 0, 0, 0);
  const invite = meta.templates.find((x) => x.kind === 'invite');
  return {
    surveyId: null, name: '', audience: emptyAudience(),
    channels: durum.sms === 'ok' ? ['sms'] : [],
    smsTemplateId: invite?.id ?? '', smsText: invite?.text ?? meta.builtin?.sms ?? '',
    sendMode: 'sequential',
    waTemplateId: meta.waTemplates.find((x) => x.isDefault)?.id ?? meta.waTemplates[0]?.id ?? '',
    emailTemplateId: meta.emailTemplates.find((x) => x.isDefault)?.id ?? '',
    startMode: 'now', startAt: toLocalInput(tomorrow), endAt: '',
    reminder: { enabled: false, everyDays: 3, maxCount: 2, templateId: meta.templates.find((x) => x.kind === 'reminder')?.id ?? '' },
    privacy: 'anonymous', singleDevice: true, takeover: 'sms', ack: false, names: {}, repeat: defaultRepeat(),
  };
}

/** Anket seçilince: ad, gizlilik, bitiş ve link kuralları anketin varsayılanlarıyla dolar */
export function applySurvey(s: WizardState, sv: WizardSurvey): WizardState {
  const end = new Date(Date.now() + sv.defaultDays * 86400000);
  end.setHours(23, 0, 0, 0);
  const date = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
  const named = sv.privacy === 'named';
  return {
    ...s, surveyId: sv.id, name: `${sv.title} — ${date}`, privacy: sv.privacy, endAt: toLocalInput(end),
    singleDevice: sv.singleDevice, takeover: sv.takeover, reminder: { ...s.reminder, enabled: named }, ack: false,
  };
}

export const audienceEmpty = (a: AudienceSpec) => !a.everyone && !a.people.length && !a.groups.length && !a.units.length && !a.dealers.length;

export const EMAIL_SUBJECT_MAX = 200;
export const EMAIL_BODY_MAX = 4000;

/** Ekrandaki e-posta metni değişince saklanacak çift: şablonun aynısıysa ikisi de null (şablon kullanılır) */
export function emailEdit(tpl: { subject?: string | null; body: string } | undefined, subject: string, body: string): { emailSubject: string | null; emailBody: string | null } {
  const same = subject === (tpl?.subject ?? '') && body === (tpl?.body ?? '');
  return same ? { emailSubject: null, emailBody: null } : { emailSubject: subject, emailBody: body };
}

/** Kanal adımı hataları (planlı ve otomatik sihirbaz ortak) */
export function channelErrors(
  s: { channels: Channel[]; smsText: string; emailSubject?: string | null; emailBody?: string | null },
  meta: WizardMeta,
  isKnown?: KnownFn,
  /** Kanal durumu + kayıtta zaten olan kanallar (mevcut kuralda yetkisiz kanal kalabilir, yenisi eklenemez) */
  kanal?: { durum: Record<Channel, KanalDurumu>; onceki?: readonly Channel[] },
): Record<string, string> {
  const e: Record<string, string> = {};
  const bilinmeyen = (text: string) => (isKnown ? unknownVars(text, isKnown) : []);
  if (!s.channels.length) {
    // Hiç kullanılabilir kanal yoksa sebep açıkça söylenir; seçim yapılamadığı için ilerlenemez
    e.channels = kanal && !Object.values(kanal.durum).includes('ok') ? 'noChannelAvailable' : 'channelRequired';
  } else if (kanal && s.channels.some((c) => kanal.durum[c] !== 'ok' && !(kanal.onceki ?? []).includes(c))) {
    e.channels = 'channelUnavailable';
  }
  // WhatsApp yalnız Meta'da onaylı şablonla gider: hiç yoksa seçilemez
  if (s.channels.includes('whatsapp') && !meta.waTemplates.length) e.waTemplateId = 'waNoTemplate';
  if (s.channels.includes('sms') && !s.smsText.trim()) e.smsText = 'smsRequired';
  else if (s.channels.includes('sms') && !s.smsText.includes('{link}')) e.smsText = 'smsNoLink';
  else if (s.channels.includes('sms') && bilinmeyen(s.smsText).length) e.smsText = unknownError(bilinmeyen(s.smsText));
  // E-posta: yalnız elle değiştirilmişse denetlenir (şablon kullanılıyorsa sunucu bakar)
  if (s.channels.includes('email') && (s.emailSubject != null || s.emailBody != null)) {
    const sub = (s.emailSubject ?? '').trim();
    const body = s.emailBody ?? '';
    if (!sub) e.emailSubject = 'emailSubjectRequired';
    else if (sub.length > EMAIL_SUBJECT_MAX) e.emailSubject = 'emailSubjectLong';
    if (!body.trim()) e.emailBody = 'emailBodyRequired';
    else if (body.length > EMAIL_BODY_MAX) e.emailBody = 'emailBodyLong';
    else if (!body.includes('{link}')) e.emailBody = 'emailNoLink';
    else if (bilinmeyen(body).length) e.emailBody = unknownError(bilinmeyen(body));
  }
  return e;
}

/** Adımın alan hataları: alan adı → çeviri anahtarı (panel:wizard.err.*) */
export function stepErrors(step: StepKey, s: WizardState, meta: WizardMeta, pv?: AudiencePreview, isKnown?: KnownFn, durum?: Record<Channel, KanalDurumu>): Record<string, string> {
  const e: Record<string, string> = {};
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  if (step === 'survey') {
    if (!sv) e.survey = 'surveyRequired';
    else if (sv.status === 'draft') e.survey = 'surveyDraft';
    if (!s.name.trim()) e.name = 'nameRequired';
  }
  if (step === 'audience') {
    if (audienceEmpty(s.audience)) e.audience = 'audienceEmpty';
    else if (pv && pv.total === 0) e.audience = 'audienceZero';
  }
  if (step === 'channel') Object.assign(e, channelErrors(s, meta, isKnown, durum && { durum }));
  if (step === 'schedule') {
    const start = s.startMode === 'later' ? Date.parse(s.startAt) : Date.now();
    if (s.startMode === 'later' && !(start > Date.now())) e.startAt = 'startPast';
    if (!s.endAt || !(Date.parse(s.endAt) > start)) e.endAt = 'endAfterStart';
    // Tekrar: açık kalma süresi sıklıktan kısa, bitiş başlangıçtan sonra, dönem sayısı 2–120 (sunucu da denetler)
    const r = repeatOf(s);
    if (r.on && !e.endAt) {
      const openDays = Math.ceil((Date.parse(s.endAt) - start) / 86400000);
      if (r.cadence === 'weeks' && !(r.everyWeeks >= 1 && r.everyWeeks <= 26)) e.repeat = 'repeatWeeks';
      else if (openDays >= minInterval(r)) e.endAt = 'repeatOverlap';
      if (r.end === 'date' && !(r.endsOn && r.endsOn > new Date(start).toISOString().slice(0, 10))) e.repeatEnd = 'repeatEndDate';
      if (r.end === 'count' && !(r.maxRuns >= 2 && r.maxRuns <= 120)) e.repeatEnd = 'repeatCount';
    }
    if (s.privacy === 'named' && s.reminder.enabled && !(s.reminder.everyDays >= 1 && s.reminder.everyDays <= 14 && s.reminder.maxCount >= 1 && s.reminder.maxCount <= 3)) e.reminder = 'reminderRange'; // en çok 3 hatırlatma (veritabanı sınırı)
  }
  return e;
}

/** Son adımın engelleri (Gönderimi başlat kilitli) */
export function blockers(s: WizardState, meta: WizardMeta, pv?: AudiencePreview): { key: string; values?: Record<string, number> }[] {
  const out: { key: string; values?: Record<string, number> }[] = [];
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  if (!pv || !sv) return out;
  if (s.privacy === 'anonymous' && pv.total < sv.threshold) out.push({ key: 'belowThreshold', values: { min: sv.threshold, count: pv.total } });
  if (pv.total - pv.unreachable <= 0) out.push({ key: 'noneReachable' });
  if (s.channels.length === 1 && s.channels[0] === 'sms' && !meta.features.smsProvider) out.push({ key: 'noProvider' });
  return out;
}

/** Varsayılan kanal sırası (kullanıcı kararı 27 Kasım): SMS → WhatsApp → E-posta */
export const KANAL_SIRASI: readonly Channel[] = ['sms', 'whatsapp', 'email'];

/** Kanal eklenince varsayılan sıradaki yerine girer; kullanıcı sonra yukarı/aşağı ile değiştirir. */
export function kanalEkle(list: Channel[], c: Channel): Channel[] {
  if (list.includes(c)) return list;
  const yer = list.findIndex((x) => KANAL_SIRASI.indexOf(x) > KANAL_SIRASI.indexOf(c));
  return yer < 0 ? [...list, c] : [...list.slice(0, yer), c, ...list.slice(yer)];
}

/** Sırada bir kanalı bir yukarı (-1) ya da aşağı (+1) taşır. */
export function kanalTasi(list: Channel[], c: Channel, yon: -1 | 1): Channel[] {
  const i = list.indexOf(c);
  const j = i + yon;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const yeni = [...list];
  [yeni[i], yeni[j]] = [yeni[j]!, yeni[i]!];
  return yeni;
}

export function toBody(s: WizardState, draftId?: string): WaveBody {
  return {
    // Kanallar öncelik sırasıyla gider (sunucu bu sırayla dener)
    surveyId: s.surveyId!, name: s.name.trim(), audience: s.audience, channels: s.channels,
    sendMode: s.channels.length > 1 ? (s.sendMode ?? 'sequential') : 'sequential',
    waTemplateId: s.channels.includes('whatsapp') && s.waTemplateId ? s.waTemplateId : null,
    emailTemplateId: s.channels.includes('email') && s.emailTemplateId ? s.emailTemplateId : null,
    // Metin şablondan farklıysa ikisi birlikte gider, değilse null (şablon kullanılır)
    emailSubject: s.channels.includes('email') ? s.emailSubject ?? null : null,
    emailBody: s.channels.includes('email') ? s.emailBody ?? null : null,
    smsText: s.channels.includes('sms') ? s.smsText : null,
    startAt: s.startMode === 'later' ? fromLocalInput(s.startAt) : null,
    endAt: fromLocalInput(s.endAt),
    reminder: s.privacy === 'named' && s.reminder.enabled ? { everyDays: s.reminder.everyDays, maxCount: s.reminder.maxCount, templateId: s.reminder.templateId } : null,
    privacy: s.privacy, singleDevice: s.singleDevice, takeover: s.takeover, draftId,
    recurrence: recurrenceOf(s),
    wizardState: s,
  };
}

function recurrenceOf(s: WizardState): WaveBody['recurrence'] {
  const r = repeatOf(s);
  if (!r.on) return null;
  return {
    cadence: r.cadence,
    everyWeeks: r.cadence === 'weeks' ? r.everyWeeks : null,
    endsOn: r.end === 'date' ? r.endsOn : null,
    maxRuns: r.end === 'count' ? r.maxRuns : null,
  };
}
