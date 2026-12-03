// Otomasyon kuralları birim testleri: doğrulama, gönderim anı (gecikme + pencere), çakışma.
import { describe, expect, it } from 'vitest';
import {
  cakisiyor,
  gecerliMi,
  gonderimAni,
  kuralHatasi,
  kuralNormalle,
  siraUygun,
  varsayilanKural,
  type RuleConfig,
} from './rule-rules.js';

const k = (o: Partial<RuleConfig> = {}): RuleConfig => ({
  ...varsayilanKural(),
  name: 'Satış sonrası',
  ...o,
});
/** Türkiye saatiyle an: "2026-12-01 14:30" → Date */
const tr = (s: string) => new Date(`${s.replace(' ', 'T')}:00+03:00`);

describe('doğrulama', () => {
  it('varsayılan kural geçerli; ad zorunlu', () => {
    expect(kuralHatasi(k(), true)).toBeNull();
    expect(kuralHatasi(k({ name: '  ' }), false)).toEqual({ name: 'required' });
  });
  it('etkinleştirmede {link} zorunlu, taslakta değil', () => {
    expect(kuralHatasi(k({ smsText: 'Linksiz' }), false)).toBeNull();
    expect(kuralHatasi(k({ smsText: 'Linksiz' }), true)).toEqual({
      smsText: 'link',
    });
  });
  it('kanallar: boş, bilinmeyen ya da tekrarlı olamaz', () => {
    expect(kuralHatasi(k({ channels: [] }), false)).toEqual({
      channels: 'channelRequired',
    });
    expect(kuralHatasi(k({ channels: ['fax' as 'sms'] }), false)).toEqual({
      channels: 'channelRequired',
    });
    expect(kuralHatasi(k({ channels: ['sms', 'sms'] }), false)).toEqual({
      channels: 'channelRequired',
    });
    expect(kuralHatasi(k({ sendMode: 'x' as 'all' }), false)).toEqual({
      sendMode: 'invalid',
    });
  });
  it('metin ve {link} yalnız SMS kanalında zorunlu', () => {
    const e = k({ channels: ['email'], smsText: '' });
    expect(kuralHatasi(e, true)).toBeNull();
    expect(kuralHatasi({ ...e, channels: ['email', 'sms'] }, true)).toEqual({
      smsText: 'link',
    });
  });
  it('WhatsApp seçiliyse onaylı şablon gerekir', () => {
    const w = k({ channels: ['sms', 'whatsapp'], sendMode: 'all' });
    expect(kuralHatasi(w, true, [], true)).toBeNull();
    expect(kuralHatasi(w, true, [], false)).toEqual({
      waTemplateId: 'waNoTemplate',
    });
    expect(kuralHatasi(k(), true, [], false)).toBeNull();
  });
  it('eski kayıt normalleşir: whatsapp alanı atılır, yeni alanlar varsayılan', () => {
    const eski = { ...k(), whatsapp: true } as RuleConfig;
    for (const a of [
      'channels',
      'sendMode',
      'smsTemplateId',
      'waTemplateId',
      'emailTemplateId',
      'emailSubject',
      'emailBody',
    ])
      delete (eski as unknown as Record<string, unknown>)[a];
    const n = kuralNormalle(eski);
    expect(n).not.toHaveProperty('whatsapp');
    expect(n.channels).toEqual(['sms']);
    expect(n.sendMode).toBe('sequential');
    expect(n.smsTemplateId).toBe('');
    expect(n.waTemplateId).toBeNull();
    expect(n.emailTemplateId).toBeNull();
    expect(n.emailSubject).toBeNull();
    expect(n.emailBody).toBeNull();
  });
  it('e-posta metni: yalnız e-posta kanalıyla denetlenir, konu + gövde birlikte, gövdede {link}', () => {
    const e = k({ channels: ['email'], smsText: '' });
    const ok = { emailSubject: 'Anket', emailBody: 'Merhaba {ad} {link}' };
    expect(kuralHatasi({ ...e, ...ok }, true)).toBeNull();
    expect(kuralHatasi({ ...e, emailSubject: 'Anket' }, false)).toEqual({
      emailBody: 'required',
    });
    expect(kuralHatasi({ ...e, ...ok, emailBody: 'Linksiz' }, false)).toEqual({
      emailBody: 'linkRequired',
    });
    // e-posta kanalı yoksa metin yok sayılır
    expect(
      kuralHatasi({ ...k(), emailSubject: 'x', emailBody: null }, true),
    ).toBeNull();
  });
  it('aralıklar', () => {
    expect(kuralHatasi(k({ linkDays: 31 }), false)).toEqual({
      linkDays: 'range',
    });
    expect(kuralHatasi(k({ recentDays: 0 }), false)).toEqual({
      recentDays: 'range',
    });
    expect(
      kuralHatasi(
        k({ reminder: { enabled: true, afterDays: 7 }, linkDays: 7 }),
        false,
      ),
    ).toEqual({ reminder: 'range' });
    expect(
      kuralHatasi(k({ window: { from: '21:00', to: '09:00' } }), false),
    ).toEqual({ window: 'range' });
    expect(kuralHatasi(k({ eventType: 'yok' }), false)).toEqual({
      eventType: 'unknown',
    });
    expect(kuralHatasi(k({ category: 'repair' }), false)).toEqual({
      category: 'unknown',
    }); // satışta tamir yok
  });
  it('özel olay türü: kodu bilinirse geçer, işlem türü verilirse hata', () => {
    const ozel = ['c_0a1b2c3d4e'];
    expect(kuralHatasi(k({ eventType: 'c_0a1b2c3d4e' }), false)).toEqual({
      eventType: 'unknown',
    }); // kurum özel kodunu bildirmediyse
    expect(
      kuralHatasi(k({ eventType: 'c_0a1b2c3d4e' }), false, ozel),
    ).toBeNull();
    expect(
      kuralHatasi(
        k({ eventType: 'c_0a1b2c3d4e', category: 'gold' }),
        false,
        ozel,
      ),
    ).toEqual({ category: 'unknown' });
    expect(kuralHatasi(k({ eventType: 'c_ffffffffff' }), false, ozel)).toEqual({
      eventType: 'unknown',
    });
  });
});

describe('gönderim anı', () => {
  const simdi = tr('2026-12-01 08:00');
  it('ertesi gün saat 10:00', () => {
    expect(gonderimAni(tr('2026-12-01 15:00'), k(), simdi)).toEqual(
      tr('2026-12-02 10:00'),
    );
  });
  it('N gün sonra belirtilen saatte', () => {
    expect(
      gonderimAni(
        tr('2026-12-01 15:00'),
        k({ delay: { kind: 'days', hours: 2, days: 3, time: '11:30' } }),
        simdi,
      ),
    ).toEqual(tr('2026-12-04 11:30'));
  });
  it('N saat sonra; pencereden sonra kalırsa ertesi gün pencere başı', () => {
    const c = k({ delay: { kind: 'hours', hours: 2, days: 1, time: '10:00' } });
    expect(gonderimAni(tr('2026-12-01 15:00'), c, simdi)).toEqual(
      tr('2026-12-01 17:00'),
    );
    expect(gonderimAni(tr('2026-12-01 20:30'), c, simdi)).toEqual(
      tr('2026-12-02 09:00'),
    );
  });
  it('pencereden önce kalırsa aynı gün pencere başı; pencere yoksa olduğu gibi', () => {
    const c = k({ delay: { kind: 'hours', hours: 1, days: 1, time: '10:00' } });
    expect(
      gonderimAni(tr('2026-12-01 05:00'), c, tr('2026-12-01 05:00')),
    ).toEqual(tr('2026-12-01 09:00'));
    expect(
      gonderimAni(
        tr('2026-12-01 05:00'),
        { ...c, window: null },
        tr('2026-12-01 05:00'),
      ),
    ).toEqual(tr('2026-12-01 06:00'));
  });
  it('geçmiş olay (Excel ile sonradan yüklenen) şimdiye çekilir, pencereye uyar', () => {
    expect(
      gonderimAni(tr('2026-11-20 15:00'), k(), tr('2026-12-01 12:00')),
    ).toEqual(tr('2026-12-01 12:00'));
    expect(
      gonderimAni(tr('2026-11-20 15:00'), k(), tr('2026-12-01 22:00')),
    ).toEqual(tr('2026-12-02 09:00'));
  });
});

it('geçerlilik aralığı', () => {
  expect(
    gecerliMi('2026-12-01', { validFrom: '2026-12-01', validTo: null }),
  ).toBe(true);
  expect(
    gecerliMi('2026-11-30', { validFrom: '2026-12-01', validTo: null }),
  ).toBe(false);
  expect(
    gecerliMi('2026-12-02', { validFrom: null, validTo: '2026-12-01' }),
  ).toBe(false);
});

describe('çakışma', () => {
  const r = {
    id: '1',
    status: 'active',
    eventType: 'sale_completed',
    units: ['10'],
  };
  it('aynı olay, kesişen birim, ikisi de etkin', () => {
    expect(
      cakisiyor(r, [
        {
          id: '2',
          status: 'active',
          eventType: 'sale_completed',
          units: ['10', '11'],
        },
      ]),
    ).toBe(true);
    expect(
      cakisiyor(r, [
        { id: '2', status: 'active', eventType: 'sale_completed', units: [] },
      ]),
    ).toBe(true);
  });
  it('farklı birim, farklı olay, duraklatılmış ya da kendisi değil', () => {
    expect(
      cakisiyor(r, [
        {
          id: '2',
          status: 'active',
          eventType: 'sale_completed',
          units: ['12'],
        },
      ]),
    ).toBe(false);
    expect(
      cakisiyor(r, [
        { id: '2', status: 'active', eventType: 'repair_delivered', units: [] },
      ]),
    ).toBe(false);
    expect(
      cakisiyor(r, [
        { id: '2', status: 'paused', eventType: 'sale_completed', units: [] },
      ]),
    ).toBe(false);
    expect(
      cakisiyor({ ...r, status: 'draft' }, [
        { id: '2', status: 'active', eventType: 'sale_completed', units: [] },
      ]),
    ).toBe(false);
  });
});

describe('kaçıncı tekrar (K17)', () => {
  it('aralık: ilk, tekrar edenler, özel aralık; ayar yoksa hepsi', () => {
    const ilk = { min: 1, max: 1, withinDays: null, sameCategory: false };
    expect([0, 1].map((n) => siraUygun(n, ilk))).toEqual([true, false]);
    const tekrar = { min: 2, max: null, withinDays: null, sameCategory: false };
    expect([0, 1, 9].map((n) => siraUygun(n, tekrar))).toEqual([
      false,
      true,
      true,
    ]);
    const aralik = { min: 3, max: 5, withinDays: 365, sameCategory: true };
    expect([1, 2, 4, 5].map((n) => siraUygun(n, aralik))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(siraUygun(7, null)).toBe(true);
  });
  it('doğrulama', () => {
    expect(
      kuralHatasi(
        k({
          occurrence: { min: 2, max: 1, withinDays: null, sameCategory: false },
        }),
        false,
      ),
    ).toEqual({
      occurrence: 'range',
    });
    expect(
      kuralHatasi(
        k({
          occurrence: { min: 1, max: null, withinDays: 0, sameCategory: false },
        }),
        false,
      ),
    ).toEqual({
      occurrence: 'range',
    });
    expect(
      kuralHatasi(
        k({
          occurrence: { min: 1, max: 1, withinDays: 365, sameCategory: true },
        }),
        false,
      ),
    ).toBeNull();
  });
});
