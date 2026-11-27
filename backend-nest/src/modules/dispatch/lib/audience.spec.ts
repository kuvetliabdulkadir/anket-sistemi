// Kitle birleştirme ve önizleme birim testleri.
import { describe, expect, it } from 'vitest';
import {
  birlestir,
  onizleme,
  ulasilamaz,
  type KaynakSatiri,
} from './audience.js';

const s = (
  key: KaynakSatiri['key'],
  ref: string,
  personId: string,
  label = '',
): KaynakSatiri => ({
  key,
  ref,
  personId,
  label,
});

describe('kitle birleştirme', () => {
  it('iki kaynaktan gelen kişi bir kez sayılır, tekrar sayısı tutulur', () => {
    const r = birlestir(
      [
        s('units', 'u1', '1', 'Satış'),
        s('units', 'u1', '2', 'Satış'),
        s('people', '', '2'),
      ],
      new Set(),
    );
    expect(r.ids).toEqual(['1', '2']);
    expect(r.duplicates).toBe(1);
    expect(r.sources).toEqual([
      { key: 'units', label: 'Satış', count: 2 },
      { key: 'people', label: '', count: 1 },
    ]);
  });

  it('aynı türden iki kaynak ayrı satırda', () => {
    const r = birlestir(
      [s('units', 'u1', '1', 'A'), s('units', 'u2', '2', 'B')],
      new Set(),
    );
    expect(r.sources.map((x) => x.label)).toEqual(['A', 'B']);
  });

  it('hariç tutulan düşer ve sayılır', () => {
    const r = birlestir(
      [s('everyone', '', '1'), s('everyone', '', '2'), s('everyone', '', '3')],
      new Set(['2', '9']),
    );
    expect(r.ids).toEqual(['1', '3']);
    expect(r.excluded).toBe(1);
  });
});

describe('önizleme', () => {
  it('telefonsuz ve SMS izni olmayan ulaşılamaz listesine girer', () => {
    const sonuc = birlestir(
      [s('people', '', '1'), s('people', '', '2'), s('people', '', '3')],
      new Set(),
    );
    const p = onizleme(sonuc, [
      {
        id: '1',
        name: 'A',
        hasPhone: true,
        smsOk: true,
        waOk: false,
        hasEmail: false,
        emailOk: true,
      },
      {
        id: '2',
        name: 'B',
        hasPhone: false,
        smsOk: true,
        waOk: true,
        hasEmail: false,
        emailOk: true,
      },
      {
        id: '3',
        name: 'C',
        hasPhone: true,
        smsOk: false,
        waOk: true,
        hasEmail: false,
        emailOk: true,
      },
    ]);
    expect(p).toMatchObject({
      total: 3,
      noPhone: 1,
      noSms: 1,
      unreachable: 2,
    });
    expect(p.unreachableList).toEqual([
      { id: '2', name: 'B', reason: 'no_phone' },
      { id: '3', name: 'C', reason: 'no_sms' },
    ]);
  });

  it('ulaşılabilirlik seçilen kanala göre: WhatsApp izni wa_ok, ikisi seçiliyse biri yeter', () => {
    const k = (smsOk: boolean, waOk: boolean) => ({
      id: '1',
      name: 'A',
      hasPhone: true,
      smsOk,
      waOk,
      hasEmail: true,
      emailOk: true,
    });
    expect(ulasilamaz(k(false, true), ['whatsapp'])).toBeNull();
    expect(ulasilamaz(k(true, false), ['whatsapp'])).toBe('no_whatsapp');
    expect(ulasilamaz(k(false, true), ['sms', 'whatsapp'])).toBeNull();
    expect(ulasilamaz(k(false, false), ['sms', 'whatsapp'])).toBe('no_consent');
    expect(ulasilamaz(k(true, false), ['sms'])).toBeNull();
  });

  it('e-posta: adres ve izin; telefonsuz kişiye e-postayla ulaşılır', () => {
    const k = (o: Partial<Parameters<typeof ulasilamaz>[0]>) => ({
      id: '1',
      name: 'A',
      hasPhone: false,
      smsOk: false,
      waOk: false,
      hasEmail: true,
      emailOk: true,
      ...o,
    });
    expect(ulasilamaz(k({}), ['sms', 'email'])).toBeNull();
    expect(ulasilamaz(k({ hasEmail: false }), ['email'])).toBe('no_email');
    expect(ulasilamaz(k({ emailOk: false }), ['email'])).toBe('no_consent');
    expect(ulasilamaz(k({ hasEmail: false }), ['sms', 'email'])).toBe(
      'no_contact',
    );
  });
});
