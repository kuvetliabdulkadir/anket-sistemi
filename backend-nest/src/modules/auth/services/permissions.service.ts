// Kullanıcının etkin izinleri ve kapsamı. Tek kaynak: guard da, /api/me de buradan okur.
//
// Etkin izin üç yerden toplanır:
//   1. Süper admin → kataloğun tamamı
//   2. Rol atamaları (iam.role_assignments → role_permissions → permissions)
//   3. Kullanıcıya özel izinler (iam.special_grants): mode='add' eklenir,
//      mode='remove' (paketten çıkarılan) en sonda düşülür
// Kurum aksiyonları kapattıysa (Ayarlar → Genel) action.* izinleri en sonda düşer.
import { Injectable } from '@nestjs/common';
import { aksiyonIzniMi } from '../../../common/security/feature-flags.js';
import { PERMISSION_CODES } from '../../../common/security/permissions.js';
import { AuthRepository } from '../repositories/auth.repository.js';
import { buildScope, type Scope } from '../lib/scope.js';

export interface EtkinYetki {
  /** İzin kodları (tekilleştirilmiş). */
  permissions: string[];
  /** Yetki paketi (rol) adı; yoksa null. */
  packageName: string | null;
  /** Hangi birimleri görebiliyor. */
  scope: Scope;
  /** Hassas izinlerin bitiş günü: kod → ISO tarih veya null (süresiz). */
  sensitiveUntil: Record<string, string | null>;
}

/** Kullanıcının rol adları, tekilleştirilmiş ve birleştirilmiş. */
function rolAdlari(roller: readonly { rolAdi: string }[]): string | null {
  const adlar = [...new Set(roller.map((r) => r.rolAdi).filter(Boolean))];
  return adlar.length > 0 ? adlar.join(', ') : null;
}

@Injectable()
export class PermissionsService {
  constructor(private readonly repo: AuthRepository) {}

  async forUser(userId: string, isSuperAdmin: boolean): Promise<EtkinYetki> {
    const y = await this.hesapla(userId, isSuperAdmin);
    if (!(await this.repo.aksiyonKapali(userId))) return y;
    return {
      ...y,
      permissions: y.permissions.filter((k) => !aksiyonIzniMi(k)),
    };
  }

  private async hesapla(
    userId: string,
    isSuperAdmin: boolean,
  ): Promise<EtkinYetki> {
    if (isSuperAdmin) {
      return {
        permissions: [...PERMISSION_CODES],
        packageName: 'Süper yönetici',
        scope: buildScope([], true),
        sensitiveUntil: {},
      };
    }

    const [roller, ekIzinler, kapsamSatirlari] = await Promise.all([
      this.repo.getRolePermissions(userId),
      this.repo.getSpecialGrants(userId),
      this.repo.getScopeRows(userId),
    ]);

    const kodlar = new Set<string>();
    for (const r of roller) if (r.kod) kodlar.add(r.kod);

    // Ek izinler rol izinlerine eklenir; bitiş tarihi varsa not edilir.
    const sensitiveUntil: Record<string, string | null> = {};
    for (const g of ekIzinler) {
      if (g.mode !== 'add') continue;
      kodlar.add(g.kod);
      sensitiveUntil[g.kod] = g.expiresAt ? g.expiresAt.toISOString() : null;
    }
    // Paketten çıkarılanlar en sonda düşer (pakette olsa da verilmez).
    for (const g of ekIzinler) if (g.mode === 'remove') kodlar.delete(g.kod);

    return {
      permissions: [...kodlar],
      // İki rolü olan kullanıcıda ikincisi kaybolmasın: adlar birleştirilir.
      packageName: rolAdlari(roller),
      scope: buildScope(kapsamSatirlari, false),
      sensitiveUntil,
    };
  }
}
