// Kişi uçları: liste, dışa aktarma, ekleme/düzenleme, toplu işlem, pasife alma, geçmiş ve
// telefonu açma. Sözleşme: frontend/packages/api/src/people.ts.
//
// Guard dizilişi: SessionGuard + PermissionGuard; hepsi "Kişileri yönet" izni ister.
// Telefonu açmanın 2FA/step-up kontrolü serviste (red de kayda geçsin diye).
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
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { BulkDto } from '../dto/bulk.dto.js';
import { PeopleQueryDto } from '../dto/people-query.dto.js';
import { PersonBodyDto } from '../dto/person-body.dto.js';
import { RevealPhoneDto } from '../dto/reveal-phone.dto.js';
import { UnblockDto } from '../dto/unblock.dto.js';
import { PeopleBulkService } from '../services/people-bulk.service.js';
import { PeopleService } from '../services/people.service.js';
import { PhoneRevealService } from '../services/phone-reveal.service.js';
import type {
  BulkResult,
  DuplicateCheck,
  HistoryRow,
  PeopleListResult,
  PersonDetail,
  PersonListItem,
} from '../people.types.js';
import { ApiTags } from '@nestjs/swagger';

@Controller()
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Kişiler')
export class PeopleController {
  constructor(
    private readonly people: PeopleService,
    private readonly bulkOps: PeopleBulkService,
    private readonly phones: PhoneRevealService,
  ) {}

  /** Liste. Süzgeçler sorgu dizesinde; sayfa boyutu sunucuda sabit (25). */
  @Get('people')
  @RequirePermission('people.manage')
  list(
    @CurrentUser() user: SessionUser,
    @Query() query: PeopleQueryDto,
  ): Promise<PeopleListResult> {
    return this.people.list(user, query);
  }

  /**
   * Dışa aktarma: süzgece uyan tüm satırlar (telefon maskeli). Excel dosyasını ekran
   * üretir; burada yalnız satırlar verilir ve işlem denetim günlüğüne yazılır.
   * Rota sırası önemli: ':id' bu yolu yakalamasın diye önce tanımlı.
   */
  @Get('people/export')
  @RequirePermission('people.manage')
  exportRows(
    @CurrentUser() user: SessionUser,
    @Query() query: PeopleQueryDto,
    @Req() req: Request,
  ): Promise<{ items: PersonListItem[] }> {
    return this.people.exportRows(user, query, istekIp(req));
  }

  /**
   * Kaydetmeden önceki kontrol: tekrar, benzerlik, kimlik değişikliği. Hiçbir şey yazmaz.
   * Düzenlemede kaydın kimliği sorgu dizesinde gelir (?id=...), gövde aynı kalır.
   * Rota sırası önemli: ':id' bu yolu yakalamasın diye önce tanımlı.
   */
  @Post('people/check')
  // Hiçbir şey oluşturmuyor: POST'un varsayılan 201'i yerine 200.
  @HttpCode(HttpStatus.OK)
  @RequirePermission('people.manage')
  check(
    @CurrentUser() user: SessionUser,
    @Body() body: PersonBodyDto,
    @Query('id') id?: string,
  ): Promise<DuplicateCheck> {
    return this.people.check(user, body, id);
  }

  /** Kişi çekmecesi. Kapsam dışı kişi "bulunamadı" sayılır. */
  @Get('people/:id')
  @RequirePermission('people.manage')
  detail(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<PersonDetail> {
    return this.people.detail(user, id);
  }

  /** Yeni kişi. Gövdede mergeInto varsa yeni kayıt açılmaz, o kayıt güncellenir. */
  @Post('people')
  @RequirePermission('people.manage')
  create(
    @CurrentUser() user: SessionUser,
    @Body() body: PersonBodyDto,
    @Req() req: Request,
  ): Promise<PersonDetail> {
    return this.people.create(user, body, istekIp(req));
  }

  /** Düzenleme. Kilitli kayıtta yalnız e-posta, izin kutuları ve gruplar değişir. */
  @Put('people/:id')
  @RequirePermission('people.manage')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() body: PersonBodyDto,
    @Req() req: Request,
  ): Promise<PersonDetail> {
    return this.people.update(user, id, body, istekIp(req));
  }

  /** Toplu işlem: gruba ekle, birim değiştir, pasife al. Yapılamayanlar sayılır. */
  @Post('people/bulk')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('people.manage')
  bulk(
    @CurrentUser() user: SessionUser,
    @Body() body: BulkDto,
    @Req() req: Request,
  ): Promise<BulkResult> {
    return this.bulkOps.bulk(user, body, istekIp(req));
  }

  /** Kişi geçmişi: ne zaman, kim, hangi alan, neyden neye, gerekçe. */
  @Get('people/:id/history')
  @RequirePermission('people.manage')
  history(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<HistoryRow[]> {
    return this.people.history(user, id);
  }

  /** Pasife alma. Kişi silinmez; eski cevapları kişiye bağlı kalır. */
  @Post('people/:id/deactivate')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('people.manage')
  deactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.people.deactivate(user, id, istekIp(req));
  }

  /**
   * Telefonun açık hâli. İzin + 2FA + step-up kontrolleri ve denetim kaydı SERVİSTE:
   * guard reddederse "kim denedi" kaydı tutulamazdı (bkz. PhoneRevealService.revealPhone).
   * Gövdedeki gerekçe zorunlu ve her açmaya ayrı yazılır.
   */
  @Post('people/:id/reveal-phone')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('people.manage')
  revealPhone(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: RevealPhoneDto,
    @Req() req: Request,
  ): Promise<{ phone: string }> {
    return this.phones.revealPhone(user, id, dto, istekIp(req));
  }

  /** Kanal engelini kaldırma (geçersiz numara, WhatsApp'ta yok, geçersiz e-posta). */
  @Post('people/:id/unblock')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('people.manage')
  unblock(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: UnblockDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.people.unblock(user, id, dto.channel, istekIp(req));
  }

  /** Yeniden aktifleştirme. Numara başkasına geçmişse ya da birimi pasifse engellenir. */
  @Post('people/:id/reactivate')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('people.manage')
  reactivate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.people.reactivate(user, id, istekIp(req));
  }
}
