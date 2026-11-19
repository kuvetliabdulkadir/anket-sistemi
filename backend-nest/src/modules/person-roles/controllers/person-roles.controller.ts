// Kişi rolü uçları. Yetki kuralı serviste: okuma herkese, yazma süper admine.
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { PersonRoleCreateDto, PersonRoleUpdateDto } from '../dto/person-role.dto.js';
import { PersonRolesService } from '../services/person-roles.service.js';
import type { PersonRole } from '../person-roles.types.js';

@Controller('person-roles')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Kişi rolleri')
export class PersonRolesController {
  constructor(private readonly roles: PersonRolesService) {}

  /** Kurumun rolleri, pasifler dahil. Kişi kartı ve kapsam ekranları buradan beslenir. */
  @Get()
  list(@CurrentUser() user: SessionUser): Promise<PersonRole[]> {
    return this.roles.list(user);
  }

  /** Yeni rol. Kod sonradan değiştirilemez; kurumda benzersizdir. */
  @Post()
  @RequireSuperAdmin()
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: PersonRoleCreateDto,
    @Req() req: Request,
  ): Promise<PersonRole> {
    return this.roles.create(user, dto, istekIp(req));
  }

  /** Rolün adı ve sırası. Kod gövdede yok: değiştirilemiyor. */
  @Put(':id')
  @RequireSuperAdmin()
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: PersonRoleUpdateDto,
    @Req() req: Request,
  ): Promise<PersonRole> {
    return this.roles.update(user, id, dto, istekIp(req));
  }

  /** Pasife alır: yeni atama yapılamaz, taşıyan kişiler rolü korur. Sistem rolünde 409. */
  @Delete(':id')
  @RequireSuperAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.roles.deactivate(user, id, istekIp(req));
  }

  /** Pasif rolü yeniden kullanıma açar. */
  @Post(':id/reactivate')
  @RequireSuperAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  reactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.roles.reactivate(user, id, istekIp(req));
  }
}
