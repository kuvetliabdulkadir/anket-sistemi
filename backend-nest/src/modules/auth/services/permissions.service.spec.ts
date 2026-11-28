// Etkin izin hesabı: paketten çıkarılan izin (mode='remove') verilmez. Veritabanı gerekmez.
import { describe, expect, it } from 'vitest';
import type { AuthRepository } from '../repositories/auth.repository.js';
import { PermissionsService } from './permissions.service.js';

type Ozel = { kod: string; mode: 'add' | 'remove'; expiresAt: Date | null };

const servis = (paket: string[], ozel: Ozel[]) =>
  new PermissionsService({
    getRolePermissions: async () =>
      paket.map((kod) => ({ rolAdi: 'Paket', kod })),
    getSpecialGrants: async () => ozel,
    getScopeRows: async () => [],
    aksiyonKapali: async () => false,
  } as unknown as AuthRepository);

describe('PermissionsService', () => {
  it('çıkarılan izin paketten düşer, ek izin eklenir', async () => {
    const y = await servis(
      ['report.view', 'dispatch.send'],
      [
        { kod: 'dispatch.send', mode: 'remove', expiresAt: null },
        { kod: 'people.revealPhone', mode: 'add', expiresAt: null },
      ],
    ).forUser('5', false);
    expect(y.permissions.sort()).toEqual(['people.revealPhone', 'report.view']);
    expect(y.sensitiveUntil).toEqual({ 'people.revealPhone': null });
  });

  it('pakette olmayan izni "çıkar" demek onu vermez', async () => {
    const y = await servis(
      ['report.view'],
      [{ kod: 'report.viewRaw', mode: 'remove', expiresAt: null }],
    ).forUser('5', false);
    expect(y.permissions).toEqual(['report.view']);
    expect(y.sensitiveUntil).toEqual({});
  });
});
