// Gönderim görünümü birim testleri.
import { describe, expect, it } from 'vitest';
import {
  basarisizlikSebebi,
  gunluk,
  kilitli,
  ozet,
  planliHatirlatmalar,
  yenidenGonderim,
  type DalgaSatiri,
} from './wave-view.js';

const T0 = new Date('2026-12-01T09:00:00Z');
const GUN = 86_400_000;

const d = (o: Partial<DalgaSatiri> = {}): DalgaSatiri => ({
  id: '1',
  name: 'G',
  survey_id: '2',
  survey_title: 'A',
  state: 'sending',
  privacy_mode: 'anonymous',
  min_group: 5,
  recipient_ct: 10,
  opens_at: T0,
  closes_at: new Date(T0.getTime() + 10 * GUN),
  stopped_at: null,
  updated_at: T0,
  sms_text: null,
  email_subject: null,
  email_body: null,
  channel_order: ['sms'],
  send_mode: 'sequential',
  recurrence_id: null,
  period_no: null,
  reminder_every_days: 3,
  reminder_max: 2,
  queued: 0,
  sent: 10,
  delivered: 0,
  read: 0,
  failed: 0,
  completed: 3,
  ...o,
});

describe('kilit', () => {
  it('anonim ve eşik altı → sayı yok', () => {
    expect(kilitli(d())).toBe(true);
    expect(ozet(d())).toMatchObject({ completed: null, locked: true });
    expect(ozet(d({ completed: 5 }))).toMatchObject({
      completed: 5,
      locked: false,
    });
    expect(ozet(d({ privacy_mode: 'named' }))).toMatchObject({
      completed: 3,
      locked: false,
    });
  });
  it('planlı ve taslakta kilit yok, sayı yok; taslakta tarih yok', () => {
    expect(ozet(d({ state: 'scheduled' }))).toMatchObject({
      completed: null,
      locked: false,
    });
    expect(ozet(d({ state: 'draft' }))).toMatchObject({
      startAt: null,
      endAt: null,
    });
  });
});

describe('planlı hatırlatmalar', () => {
  it('yalnız isimli; gidenler düşülür; son günden sonrası yok', () => {
    expect(planliHatirlatmalar(d(), 0)).toEqual([]);
    const n = d({ privacy_mode: 'named' });
    expect(planliHatirlatmalar(n, 0).map((x) => x.at)).toEqual([
      new Date(T0.getTime() + 3 * GUN).toISOString(),
      new Date(T0.getTime() + 6 * GUN).toISOString(),
    ]);
    expect(planliHatirlatmalar(n, 1)).toHaveLength(1);
    expect(
      planliHatirlatmalar(
        d({
          privacy_mode: 'named',
          closes_at: new Date(T0.getTime() + 4 * GUN),
        }),
        0,
      ),
    ).toHaveLength(1);
    expect(
      planliHatirlatmalar(d({ privacy_mode: 'named', state: 'stopped' }), 0),
    ).toEqual([]);
  });
});

describe('günlük katılım', () => {
  it('boş günler 0, bugünden sonrası yok', () => {
    const r = gunluk(
      d(),
      new Map([['2026-12-02', 4]]),
      new Date(T0.getTime() + 2 * GUN),
    );
    expect(r).toEqual([
      { day: '2026-12-01T00:00:00.000Z', completed: 0 },
      { day: '2026-12-02T00:00:00.000Z', completed: 4 },
      { day: '2026-12-03T00:00:00.000Z', completed: 0 },
    ]);
  });
});

it('hata adı çevirisi', () => {
  expect(basarisizlikSebebi('operator_reject')).toBe('operator_rejected');
  expect(basarisizlikSebebi('invalid_number')).toBe('invalid_number');
});

describe('yenidenGonderim', () => {
  const r = (o: Partial<Parameters<typeof yenidenGonderim>[0]> = {}) => ({
    error_reason: 'invalid_email', error_code: null, address_changed: false,
    person_active: true, queued: false, reachable: true, ...o,
  });
  it('bilgi hatası ve şimdi ulaşılabilir → düzeltildi, gönderilebilir', () => {
    expect(yenidenGonderim(r(), true)).toEqual({ fixed: true, block: null });
    expect(yenidenGonderim(r({ error_reason: 'no_consent' }), true).fixed).toBe(true);
  });
  it('sağlayıcı hatası düzeltilmiş sayılmaz ama gönderilebilir; adres değiştiyse düzeltilmiş', () => {
    expect(yenidenGonderim(r({ error_reason: 'temporary' }), true)).toEqual({ fixed: false, block: null });
    expect(yenidenGonderim(r({ error_reason: 'smtp_rejected', address_changed: true }), true).fixed).toBe(true);
  });
  it('gönderilemeyen satırın sebebi: kapalı > kuyrukta > pasif > kanal yok', () => {
    expect(yenidenGonderim(r({ queued: true }), false)).toEqual({ fixed: true, block: 'closed' });
    expect(yenidenGonderim(r({ queued: true }), true).block).toBe('queued');
    expect(yenidenGonderim(r({ person_active: false }), true)).toEqual({ fixed: false, block: 'inactive' });
    expect(yenidenGonderim(r({ reachable: false }), true)).toEqual({ fixed: false, block: 'no_channel' });
  });
});
