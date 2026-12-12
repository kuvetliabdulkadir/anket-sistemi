// Doldurma modülü (Faz 3 / 3.9): kişinin SMS linkiyle anketi doldurduğu uçlar (/api/f/*).
// Panel oturumu kullanılmaz; kimlik linkteki token + cihaz çerezi.
//
// Dosya haritası:
//   lib/link-decision.ts           link → cihaz kararı (bağla / devam / başka cihaz) — saf, testli
//   lib/fill-view.ts               link durumu ve doldurma ekranının anketi — saf, testli
//   repositories/fill.repository   davet, oturum, token harcama SQL'i
//   services/fill.service.ts       link açma (GET)
//   services/fill-auth.service.ts  diğer uçların ortak yetkisi (token + çerez), hata kodları
//   services/fill-lease.service.ts tek cihaz kilidi
//   services/fill-draft.service.ts yarım cevap (davete özel anahtarla şifreli)
//   services/fill-submit.service.ts gönder: cevap eşleme + maskeleme (K14) + tek işlem
//   services/fill-takeover.service.ts + repositories/takeover.repository  başka cihaza geçiş (K16)
//   lib/takeover-rules.ts          kod hakkı (günde 1, toplam 3), HMAC, SMS metni — saf, testli
//   lib/answer-rows.ts, lib/mask.ts cevap → tablo satırı; isim/telefon gizleme — saf, testli
//   controllers/fill.controller.ts /api/f/:token …, cihaz çerezi
//   services/fill-audit.service.ts  doldurma olayları işlem loguna (anonimde davet/IP yok)
//   services/fill-abuse.service.ts + controllers/fill-abuse.interceptor  hatalı denemeye IP freni
import { Module } from '@nestjs/common';
import { AutomationsModule } from '../automations/automations.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { PeopleModule } from '../people/people.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { FillAbuseInterceptor } from './controllers/fill-abuse.interceptor.js';
import { FillController } from './controllers/fill.controller.js';
import { FillAbuseService } from './services/fill-abuse.service.js';
import { FillAuditService } from './services/fill-audit.service.js';
import { FillRepository } from './repositories/fill.repository.js';
import { FillAuthService } from './services/fill-auth.service.js';
import { FillDraftService } from './services/fill-draft.service.js';
import { FillLeaseService } from './services/fill-lease.service.js';
import { FillSubmitService } from './services/fill-submit.service.js';
import { FillTakeoverService } from './services/fill-takeover.service.js';
import { TakeoverRepository } from './repositories/takeover.repository.js';
import { PhotoService } from './services/photo.service.js';
import { FillService } from './services/fill.service.js';

@Module({
  // PeopleModule: kod SMS'i için telefonu açmak; ReportsModule: cevap sonrası parti dağıtımı
  imports: [AutomationsModule, MessagingModule, PeopleModule, ReportsModule],
  controllers: [FillController],
  providers: [
    PhotoService,
    FillRepository,
    FillService,
    FillAuthService,
    FillLeaseService,
    FillDraftService,
    FillSubmitService,
    FillTakeoverService,
    TakeoverRepository,
    FillAbuseService,
    FillAuditService,
    FillAbuseInterceptor,
  ],
})
export class FillModule {}
