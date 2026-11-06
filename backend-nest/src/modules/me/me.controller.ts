// GET /api/me — oturumdaki kişi. Yanıt biçimi sözleşmedeki Me tipine birebir uyar
// (frontend/packages/api/src/panel.ts). Ekranlar menüyü ve butonları buna göre gösterir.
import { Controller, Get, UseGuards } from '@nestjs/common';
import { PERMISSIONS } from '../../common/permissions.js';
import { AuthRepository, type SessionUser } from '../auth/auth.repository.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { AllowPasswordChange, SessionGuard } from '../auth/session.guard.js';

/** Sözleşmedeki Me tipi. */
interface Me {
  id: string;
  name: string;
  packageName: string | null;
  isAdmin: boolean;
  permissions: string[];
  pendingCount: number;
  /** Sözleşmeye eklenen alan: 2FA kurulu mu (Adım 8'de ekranlarda kullanılacak). */
  totpEnabled: boolean;
  /** Geçici parola: ekran parola değiştirmeye yönlendirir. */
  mustChangePassword: boolean;
}

@Controller('me')
export class MeController {
  constructor(private readonly repo: AuthRepository) {}

  @Get()
  @UseGuards(SessionGuard)
  // Geçici parolalı kullanıcı da kendini okuyabilmeli, yoksa ekran kimi yönlendireceğini bilemez.
  @AllowPasswordChange()
  async me(@CurrentUser() user: SessionUser): Promise<Me> {
    // Süper admin her izne sahiptir; kontrol tek yerde dursun diye katalog buradan veriliyor.
    if (user.isSuperAdmin) {
      return {
        id: user.userId,
        name: user.name,
        packageName: 'Süper yönetici',
        isAdmin: true,
        permissions: [...PERMISSIONS],
        pendingCount: 0,
        totpEnabled: user.totpConfirmed,
        mustChangePassword: user.mustChangePassword,
      };
    }

    const { kodlar, paketAdi } = await this.repo.getEffectivePermissions(user.userId);

    return {
      id: user.userId,
      name: user.name,
      packageName: paketAdi,
      isAdmin: false,
      permissions: kodlar,
      // Bekleyen anket sayısı: iam.users ile people.persons arasında bağ olmadığı için
      // şimdilik 0. "Bekleyen Anketlerim" sonraki fazda bağlanacak.
      pendingCount: 0,
      totpEnabled: user.totpConfirmed,
      mustChangePassword: user.mustChangePassword,
    };
  }
}
