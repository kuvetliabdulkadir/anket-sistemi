// CSRF ek katmanı: köken denetimi kuralları.
import { describe, expect, it } from 'vitest';
import { istekKokeni, izinliKokenler, kokenUygun } from './origin-check.js';

const izinli = izinliKokenler(
  (k) =>
    ({
      PANEL_URL: 'https://anket.kurum.com/',
      FILL_URL: 'https://anket.kurum.com/f',
      CORS_ORIGINS: ' https://anket.kurum.com , bozuk-adres',
    })[k],
);

describe('köken denetimi', () => {
  it('izinli küme PANEL_URL, FILL_URL ve CORS_ORIGINS kökenlerinden; bozuk adres atlanır', () => {
    expect([...izinli]).toEqual(['https://anket.kurum.com']);
  });

  it('Origin yoksa Referer kökeni; ikisi de yoksa null; "null" köken olduğu gibi', () => {
    expect(istekKokeni({ origin: 'https://anket.kurum.com' })).toBe(
      'https://anket.kurum.com',
    );
    expect(
      istekKokeni({ referer: 'https://anket.kurum.com/ayarlar?x=1' }),
    ).toBe('https://anket.kurum.com');
    expect(istekKokeni({})).toBeNull();
    expect(istekKokeni({ origin: 'null' })).toBe('null');
  });

  it('değiştiren istek yalnız izinli kökenden; başka alt alan adı reddedilir', () => {
    expect(kokenUygun('POST', 'https://anket.kurum.com', izinli)).toBe(true);
    expect(kokenUygun('DELETE', 'https://blog.kurum.com', izinli)).toBe(false);
    expect(kokenUygun('PUT', 'null', izinli)).toBe(false);
  });

  it('okuma istekleri ve başlıksız (tarayıcı dışı) istekler denetlenmez', () => {
    expect(kokenUygun('GET', 'https://blog.kurum.com', izinli)).toBe(true);
    expect(kokenUygun('options', 'https://blog.kurum.com', izinli)).toBe(true);
    expect(kokenUygun('POST', null, izinli)).toBe(true);
  });
});
