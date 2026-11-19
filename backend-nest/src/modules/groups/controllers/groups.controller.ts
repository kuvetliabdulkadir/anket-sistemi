// Grup uçları. Sözleşme: frontend/packages/api/src/groups.ts
//
// Guard dizilişi: SessionGuard + PermissionGuard.
//
// İZİN AYRIMI (sahte API ile aynı): OKUMA uçları yalnız oturum ister, "Grupları yönet"
// iznini İSTEMEZ. Nedeni: grup listesini gönderim sihirbazındaki kitle seçici de okuyor;
// oraya girebilen her yöneticinin grup yönetme izni olması beklenmez. Kapsam yine
// geçerli olduğu için yönetici başka birimin kişilerini bu uçtan da göremez.
// YAZMA uçlarının hepsi groups.manage ister.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { GroupBodyDto } from '../dto/group-body.dto.js';
import { MembersDto } from '../dto/members.dto.js';
import { PreviewDto } from '../dto/preview.dto.js';
import { GroupsService } from '../services/groups.service.js';
import type { GroupDetail, GroupPreview, GroupSummary } from '../groups.types.js';
import { ApiTags } from '@nestjs/swagger';

@Controller()
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Gruplar')
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  /** Liste. Sayfalama yok: gruplar az, ekranın süzgeçleri istemcide çalışıyor. */
  @Get('groups')
  list(@CurrentUser() user: SessionUser): Promise<GroupSummary[]> {
    return this.groups.list(user);
  }

  /**
   * Kural önizlemesi. Rota sırası önemli: ':id' bu yolu yakalamasın diye önce tanımlı.
   * Hiçbir şey yazmadığı için POST olmasına rağmen izin istemez (gövdeyle sorgu).
   */
  @Post('groups/preview')
  @HttpCode(HttpStatus.OK)
  preview(
    @CurrentUser() user: SessionUser,
    @Body() dto: PreviewDto,
  ): Promise<GroupPreview> {
    return this.groups.preview(user, dto);
  }

  /** Çekmece: kural, kapsam içi üyeler ve düzenleme yetkisi. */
  @Get('groups/:id')
  detail(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<GroupDetail> {
    return this.groups.detail(user, id);
  }

  /** Yeni grup: statik (seçili kişiler) ya da dinamik (kurala uyanlar). */
  @Post('groups')
  @RequirePermission('groups.manage')
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: GroupBodyDto,
    @Req() req: Request,
  ): Promise<GroupDetail> {
    return this.groups.create(user, dto, istekIp(req));
  }

  /** Grubu günceller. Kayıtta zaten duran koşul kapsam denetiminden muaftır. */
  @Put('groups/:id')
  @RequirePermission('groups.manage')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: GroupBodyDto,
    @Req() req: Request,
  ): Promise<GroupDetail> {
    return this.groups.update(user, id, dto, istekIp(req));
  }

  /** Üye ekleme (yalnız statik grup); dönen sayı gerçekten eklenen üye. */
  @Post('groups/:id/members')
  @RequirePermission('groups.manage')
  @HttpCode(HttpStatus.OK)
  addMembers(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: MembersDto,
    @Req() req: Request,
  ): Promise<{ added: number }> {
    return this.groups.addMembers(user, id, dto, istekIp(req));
  }

  /**
   * Üye çıkarma. Ayrı bir /members/remove yolu kullanılıyor; gövdeli DELETE isteği
   * bazı vekil sunucularda gövdeyi düşürür (sözleşme de bu yolu tanımlıyor).
   */
  @Post('groups/:id/members/remove')
  @RequirePermission('groups.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeMembers(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: MembersDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.groups.removeMembers(user, id, dto, istekIp(req));
  }

  /** Pasif grubu yeniden kullanıma açar. */
  @Post('groups/:id/activate')
  @RequirePermission('groups.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  activate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.groups.setActive(user, id, true, istekIp(req));
  }

  /** Grubu pasife alır: gönderim kitlesi olarak seçilemez, üyeleri silinmez. */
  @Post('groups/:id/deactivate')
  @RequirePermission('groups.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.groups.setActive(user, id, false, istekIp(req));
  }
}
