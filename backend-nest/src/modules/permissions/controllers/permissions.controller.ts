// GET /api/permissions/catalog — izin listesi. Sözleşme: frontend managers.ts → PermissionCatalog.
// Liste koda gömülü değil, buradan gelir; ekran yalnız kodları Türkçeye çevirir.
//
// Yalnız admin görür (mock'ta da öyle): yetki paketi düzenleme ekranının verisi.
import { Controller, Get, UseGuards } from '@nestjs/common';
import { catalogResponse, type PermGroup } from '../../../common/security/permissions.js';
import { PermissionGuard, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { ApiTags } from '@nestjs/swagger';

@Controller('permissions')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Sistem')
export class PermissionsController {
  /** İzin kataloğu: gruplanmış izin kodları ve hangilerinin hassas olduğu. */
  @Get('catalog')
  catalog(): {
    groups: { id: PermGroup; perms: { code: string; sensitive: boolean }[] }[];
  } {
    return catalogResponse();
  }
}
