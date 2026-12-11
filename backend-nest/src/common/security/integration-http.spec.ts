import { afterEach, describe, expect, it, vi } from 'vitest';
import { integrationHttp, integrationTarget, IntegrationTargetError } from './integration-http.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('entegrasyon hedef politikası', () => {
  it('onaylı kurum içi IPv4, IPv6 ve alan adı hedeflerine izin verir', () => {
    expect(integrationTarget('https://portal.test/api', 'https://portal.test=10.20.0.10')).toMatchObject({ adres: '10.20.0.10', family: 4 });
    expect(integrationTarget('http://[fd00::5]:8080/api', 'http://[fd00::5]:8080')).toMatchObject({ adres: 'fd00::5', family: 6 });
  });

  it('onaysız portu ve IP ile eşlenmemiş alan adını reddeder', () => {
    expect(() => integrationTarget('https://portal.test:8443', 'https://portal.test=10.20.0.10')).toThrow(IntegrationTargetError);
    expect(() => integrationTarget('https://portal.test', 'https://portal.test')).toThrow(IntegrationTargetError);
  });

  it('yerel sistem ve link-local adresleri üretimde izin listesinde olsa da reddeder', () => {
    vi.stubEnv('NODE_ENV', 'production');
    for (const adres of ['127.0.0.1', '::1', 'fe80::1', '169.254.1.1', '::ffff:127.0.0.1']) {
      expect(() => integrationTarget('https://portal.test', `https://portal.test=${adres}`)).toThrow(IntegrationTargetError);
    }
  });

  it('önceden kayıtlı hedef izin listesinde yoksa ağ isteğini başlatmaz', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    await expect(integrationHttp('https://portal.test', '/tickets', undefined, {}, (r) => r.json()))
      .rejects.toBeInstanceOf(IntegrationTargetError);
    expect(fetch).not.toHaveBeenCalled();
  });
});
