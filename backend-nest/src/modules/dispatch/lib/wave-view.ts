// Gönderimler ekranının saf hesapları (Faz 3 / Adım 3.6): özet satırı, kilit, planlı hatırlatmalar,
// günlük katılım. Sözleşme: frontend/packages/api/src/waves.ts. Referans: mock/handlers/waves.ts.
//
// Gizlilik (K6/K16): anonim gönderimde tamamlanan sayısı gönderimin eşiğinin altındaysa "kilitli":
// sayılar null döner. Sahte API kilide anketin toplamıyla bakıyordu; burada gönderimin kendisiyle.
import { siraSec } from '../../messaging/lib/channel-choice.js';

export type WaveStatus =
  'draft' | 'scheduled' | 'sending' | 'completed' | 'stopped';

/** Okuma sorgusunun satırı. */
export interface DalgaSatiri {
  id: string;
  name: string;
  survey_id: string;
  survey_title: string;
  state: WaveStatus;
  privacy_mode: 'named' | 'anonymous';
  min_group: number;
  recipient_ct: number;
  opens_at: Date | null;
  closes_at: Date | null;
  stopped_at: Date | null;
  updated_at: Date;
  sms_text: string | null;
  /** gönderimde düzenlenen e-posta metni (yoksa şablon) */
  email_subject: string | null;
  email_body: string | null;
  /** denenecek kanallar, sırayla (053) */
  channel_order: string[];
  send_mode: 'sequential' | 'all';
  /** tekrarlayan gönderimin dönemi (6.6) */
  recurrence_id: string | null;
  period_no: number | null;
  reminder_every_days: number | null;
  reminder_max: number;
  queued: number;
  sent: number;
  delivered: number;
  /** okundu (iletildi içinde; yalnız WhatsApp bildirir) */
  read: number;
  failed: number;
  completed: number;
}

export const basladi = (d: { state: WaveStatus }) =>
  d.state !== 'draft' && d.state !== 'scheduled';

/** Anonim + tamamlanan eşik altında → kilitli (yalnız başlamış gönderimde anlamlı). */
export const kilitli = (d: DalgaSatiri) =>
  basladi(d) && d.privacy_mode === 'anonymous' && d.completed < d.min_group;

export function ozet(d: DalgaSatiri) {
  const kilit = kilitli(d);
  return {
    id: d.id,
    name: d.name,
    surveyId: d.survey_id,
    surveyTitle: d.survey_title,
    status: d.state,
    privacy: d.privacy_mode,
    channels: siraSec(d.channel_order),
    // Tekrarlayan gönderimin dönemi (Faz 6): listede "3. dönem"
    recurrence: d.recurrence_id ? { id: d.recurrence_id, periodNo: d.period_no! } : null,
    recipients: d.recipient_ct,
    delivered: d.delivered,
    failed: d.failed,
    completed: basladi(d) && !kilit ? d.completed : null,
    locked: kilit,
    startAt: d.state === 'draft' ? null : (d.opens_at?.toISOString() ?? null),
    endAt: d.state === 'draft' ? null : (d.closes_at?.toISOString() ?? null),
    updatedAt: d.updated_at.toISOString(),
  };
}

/** Hatırlatma kuralı (yalnız isimli ve açıksa). */
export const hatirlatmaKurali = (d: DalgaSatiri) =>
  d.privacy_mode === 'named' && d.reminder_max > 0 && d.reminder_every_days
    ? { everyDays: d.reminder_every_days, maxCount: d.reminder_max }
    : null;

/**
 * Planlı hatırlatmalar: tur n = başlangıç + n·gün (zamanlayıcıyla aynı), son günden önce,
 * gönderilmişlerin sayısı düşülerek. Durmuş / bitmiş gönderimde planlı yok.
 */
export function planliHatirlatmalar(
  d: DalgaSatiri,
  gidenSayisi: number,
): { at: string; status: 'planned'; count: null }[] {
  const k = hatirlatmaKurali(d);
  if (!k || !d.opens_at || !['scheduled', 'sending'].includes(d.state))
    return [];
  const out: { at: string; status: 'planned'; count: null }[] = [];
  for (let n = gidenSayisi + 1; n <= k.maxCount; n++) {
    const at = new Date(d.opens_at.getTime() + n * k.everyDays * 86_400_000);
    if (d.closes_at && at >= d.closes_at) break;
    out.push({ at: at.toISOString(), status: 'planned', count: null });
  }
  return out;
}

/** Günlük katılım: başlangıçtan bugüne (ya da bitiş/durdurmaya) her gün, boş günler 0. */
export function gunluk(
  d: DalgaSatiri,
  sayilar: ReadonlyMap<string, number>, // 'YYYY-MM-DD' → tamamlanan
  simdi: Date,
): { day: string; completed: number }[] {
  if (!d.opens_at) return [];
  const bitis = Math.min(
    simdi.getTime(),
    d.closes_at?.getTime() ?? Infinity,
    d.stopped_at?.getTime() ?? Infinity,
  );
  const gun = (t: Date) => t.toISOString().slice(0, 10);
  const out: { day: string; completed: number }[] = [];
  const t = new Date(`${gun(d.opens_at)}T00:00:00Z`);
  while (t.getTime() <= bitis && out.length < 400) {
    out.push({ day: t.toISOString(), completed: sayilar.get(gun(t)) ?? 0 });
    t.setUTCDate(t.getUTCDate() + 1);
  }
  return out;
}

const BILINEN_SEBEPLER = new Set([
  'invalid_number', 'operator_rejected', 'no_consent', 'no_phone', 'not_on_whatsapp', 'wa_blocked',
  'template_rejected', 'no_email', 'invalid_email', 'email_suppressed', 'smtp_rejected', 'channel_off',
  'smtp_auth_failed', 'smtp_connection_failed', 'undelivered', 'temporary', 'sms_auth_failed', 'sms_no_balance',
]);

export function basarisizlikSebebi(reason: string | null, channel = 'sms'): string {
  const code = reason === 'operator_reject' ? 'operator_rejected' : reason;
  if (code === 'operator_rejected' && channel !== 'sms') {
    return channel === 'whatsapp' ? 'wa_failed' : 'unknown';
  }
  return code && BILINEN_SEBEPLER.has(code) ? code : 'unknown';
}

/** Kişinin bilgisi / izniyle ilgili hatalar: bilgi düzeltilince aynı hata tekrarlanmaz. */
const BILGI_HATALARI = new Set([
  'invalid_number', 'invalid_email', 'no_phone', 'no_email', 'no_consent', 'not_on_whatsapp',
  'email_suppressed', 'suppressed',
]);

/** Yeniden gönderilemiyorsa sebebi (ekranda: wave.failed.block.*). */
export type YenidenEngel = 'closed' | 'queued' | 'inactive' | 'no_channel';

/**
 * Başarısız satırının güncel durumu. fixed: hata kişi bilgisi / izninden ve şimdi gönderilebilecek bir
 * kanal var (adres düzeltildi ya da izin verildi). block: yeniden gönderilemiyorsa sebebi, yoksa null.
 * acik: gönderim sürüyor ve son gün geçmemiş.
 */
export function yenidenGonderim(
  r: {
    error_reason: string | null;
    error_code: string | null;
    address_changed: boolean;
    person_active: boolean;
    queued: boolean;
    reachable: boolean;
  },
  acik: boolean,
): { fixed: boolean; block: YenidenEngel | null } {
  const ulasir = r.person_active && r.reachable;
  const bilgi =
    BILGI_HATALARI.has(r.error_reason ?? '') || (r.error_code ?? '').startsWith('email_skipped:');
  const fixed = ulasir && (bilgi || r.address_changed);
  const block: YenidenEngel | null = !acik
    ? 'closed'
    : r.queued
      ? 'queued'
      : !r.person_active
        ? 'inactive'
        : !r.reachable
          ? 'no_channel'
          : null;
  return { fixed, block };
}
