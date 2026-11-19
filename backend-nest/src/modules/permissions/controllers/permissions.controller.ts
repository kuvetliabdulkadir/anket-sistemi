// GET /api/permissions/catalog — izin listesi. Sözleşme: frontend managers.ts → PermissionCatalog.
// Liste koda gömülü değil, buradan gelir; ekran yalnız kodları Türkçeye çevirir.
//
// Yalnız admin görür (mock'ta da öyle): yetki paketi düzenleme ekranının verisi.
import { Controller, Get, HttpStatus, UseGuards } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import { catalogResponse, type PermGroup } from '../../../common/security/permissions.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { ApiTags } from '@nestjs/swagger';

@Controller('permissions')
@ApiTags('Sistem')
export class PermissionsController {
  /** İzin kataloğu: gruplanmış izin kodları ve hangilerinin hassas olduğu. */
  @Get('catalog')
  @UseGuards(SessionGuard)
  catalog(@CurrentUser() user: SessionUser): {
    groups: { id: PermGroup; perms: { code: string; sensitive: boolean }[] }[];
  } {
    if (!user.isSuperAdmin) throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    return catalogResponse();
  }
}
