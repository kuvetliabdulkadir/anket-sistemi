// Gece saklama temizliği birim testleri: İstanbul saati, günde bir kuralı, kişi/kullanıcı + ham import satırları.
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../../../audit/audit.service.js';
import type { SettingsRepository } from '../repositories/settings.repository.js';
import { RetentionPurgeService } from './retention-purge.service.js';

function kur(o: {
  sureDolanlar?: { tenantId: string; kind: 'people' | 'users'; id: string }[];
  importPartileri?: { tenantId: string; batchId: string }[];
  silinenImportSatiri?: number;
}) {
  const kimliksizlestir = vi.fn(async () => undefined);
  const hamImportSatirlariniTemizle = vi.fn(
    async () => o.silinenImportSatiri ?? 0,
  );
  const repo = {
    sureDolanlar: vi.fn(async () => o.sureDolanlar ?? []),
    sureDolanImportPartileri: vi.fn(async () => o.importPartileri ?? []),
    kimliksizlestir,
    hamImportSatirlariniTemizle,
    transaction: vi.fn(async (fn: (trx: unknown) => Promise<unknown>) =>
      fn({}),
    ),
  } as unknown as SettingsRepository;

  const audit = {
    append: vi.fn(async () => undefined),
  } as unknown as AuditService;

  const service = new RetentionPurgeService(repo, audit);
  return { service, repo, audit, kimliksizlestir, hamImportSatirlariniTemizle };
}

describe('RetentionPurgeService', () => {
  it('İstanbul 03:00 öncesi çalışmaz; aynı gün ikinci turda tekrarlamaz', async () => {
    const { service, repo } = kur({
      sureDolanlar: [{ tenantId: '1', kind: 'people', id: '10' }],
    });
    // 2026-12-02 02:30 Istanbul = 2026-12-01 23:30 UTC
    expect(await service.tur(new Date('2026-12-01T23:30:00Z'))).toBe(0);
    expect(repo.sureDolanlar).not.toHaveBeenCalled();

    // 2026-12-02 03:05 Istanbul = 2026-12-02 00:05 UTC
    expect(await service.tur(new Date('2026-12-02T00:05:00Z'))).toBe(1);
    expect(await service.tur(new Date('2026-12-02T04:00:00Z'))).toBe(0);
  });

  it('yalnız kişi/kullanıcı temizlenince audit meta importRows içermez (geriye dönük uyumlu)', async () => {
    const { service, audit } = kur({
      sureDolanlar: [
        { tenantId: '1', kind: 'people', id: '10' },
        { tenantId: '1', kind: 'users', id: '20' },
      ],
    });
    const n = await service.tur(new Date('2026-12-02T01:00:00Z'));
    expect(n).toBe(2);
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: '1',
        action: 'retention.purge',
        meta: { people: 1, users: 1 },
      }),
    );
  });

  it('süresi dolan Excel aktarma partilerinin ham satırlarını temizler ve denetim kaydına yazar', async () => {
    const { service, audit, hamImportSatirlariniTemizle } = kur({
      sureDolanlar: [{ tenantId: '1', kind: 'people', id: '10' }],
      importPartileri: [
        { tenantId: '1', batchId: '501' },
        { tenantId: '1', batchId: '502' },
        { tenantId: '2', batchId: '601' },
      ],
      silinenImportSatiri: 15,
    });

    const n = await service.tur(new Date('2026-12-02T01:00:00Z'));
    expect(n).toBe(1 + 15 + 15);
    expect(hamImportSatirlariniTemizle).toHaveBeenCalledWith(expect.anything(), [
      '501',
      '502',
    ]);
    expect(hamImportSatirlariniTemizle).toHaveBeenCalledWith(expect.anything(), [
      '601',
    ]);
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: '1',
        meta: { people: 1, users: 0, importRows: 15 },
      }),
    );
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: '2',
        meta: { people: 0, users: 0, importRows: 15 },
      }),
    );
  });
});

