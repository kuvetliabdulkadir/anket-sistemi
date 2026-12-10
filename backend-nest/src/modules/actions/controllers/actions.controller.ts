// Aksiyon uçları. Her uç action.view ister; yönetme / sorumlu kuralları serviste.
// Sabit yollar (assignees) :id'den önce tanımlı.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  ActionBodyDto,
  ActionFollowersDto,
  ActionNoteDto,
  ActionStateDto,
} from '../dto/action.dto.js';
import { ActionsService } from '../services/actions.service.js';

@Controller('actions')
@UseGuards(SessionGuard, PermissionGuard)
@RequirePermission('action.view')
@ApiTags('Aksiyonlar')
export class ActionsController {
  constructor(private readonly actions: ActionsService) {}

  /** Süzgeç: state (virgüllü), overdue=1, owner=me|id, unit, survey, q, page. */
  @Get()
  list(
    @CurrentUser() user: SessionUser,
    @Query()
    q: {
      state?: string;
      overdue?: string;
      owner?: string;
      unit?: string;
      survey?: string;
      q?: string;
      page?: string;
    },
  ) {
    return this.actions.list(user, q);
  }

  /** Sorumlu / takipçi olabilecekler (action.manage). */
  @Get('assignees')
  assignees(@CurrentUser() user: SessionUser, @Query('unit') unit?: string) {
    return this.actions.assignees(user, unit || undefined);
  }

  /** Aksiyonun detayını, notlarını ve takipçilerini döner. */
  @Get(':id')
  get(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.actions.get(user, id);
  }

  /** Yeni aksiyon kaydı oluşturur. */
  @Post()
  create(
    @CurrentUser() user: SessionUser,
    @Body() b: ActionBodyDto,
    @Req() req: Request,
  ) {
    return this.actions.create(user, b, istekIp(req));
  }

  /** Aksiyon kaydının başlık, açıklama, sorumlu ve öncelik bilgilerini günceller. */
  @Put(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: ActionBodyDto,
    @Req() req: Request,
  ) {
    return this.actions.update(user, id, b, istekIp(req));
  }

  /** Aksiyonun durumunu değiştirir. */
  @Post(':id/state')
  @HttpCode(HttpStatus.OK)
  state(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: ActionStateDto,
    @Req() req: Request,
  ) {
    return this.actions.changeState(user, id, b, istekIp(req));
  }

  /** Aksiyona yeni not ekler. */
  @Post(':id/notes')
  @HttpCode(HttpStatus.OK)
  note(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: ActionNoteDto,
  ) {
    return this.actions.addNote(user, id, b);
  }

  /** Aksiyonun takipçi listesini günceller. */
  @Put(':id/followers')
  followers(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() b: ActionFollowersDto,
    @Req() req: Request,
  ) {
    return this.actions.setFollowers(user, id, b, istekIp(req));
  }
}
