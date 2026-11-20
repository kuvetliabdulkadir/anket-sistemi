import { describe, expect, it } from 'vitest';
import { testVeritabani } from './test-db-guard.js';

describe('testVeritabani', () => {
  it('localhost ve _test ile biten ad geçer', () => {
    expect(
      testVeritabani('postgres://postgres:x@localhost:5432/anket_test'),
    ).toBe('anket_test');
    expect(
      testVeritabani('postgres://u:p%40q@127.0.0.1/anket_test?sslmode=disable'),
    ).toBe('anket_test');
  });

  it('geliştirme veritabanı reddedilir', () => {
    expect(() =>
      testVeritabani('postgres://postgres:x@localhost:5432/anket'),
    ).toThrow(/_test/);
    expect(() =>
      testVeritabani('postgres://postgres:x@localhost:5432/anket_test_eski'),
    ).toThrow(/_test/);
  });

  it('uzak sunucu ve boş adres reddedilir', () => {
    expect(() =>
      testVeritabani('postgres://u:p@db.ornek.com:5432/anket_test'),
    ).toThrow(/localhost/);
    expect(() => testVeritabani(undefined)).toThrow(/DATABASE_URL/);
  });
});
