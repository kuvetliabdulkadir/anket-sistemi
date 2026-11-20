// Anketlerim ekranındaki gönderim işlemleri (Faz 3 / Adım 3.7). Sözleşme: surveyList.ts
// (extend, close, cancelSchedule, remind). Hatalar: 404 SURVEY_NOT_FOUND, 409 SURVEY_STATE,
// 422 VALIDATION (deadline: after_current).
//
//   uzat     aktif ankette süren gönderimlerin son günü (kısaltılmaz)
//   kapat    aktif anket erken biter; süren gönderimler biter, planlılar taslağa döner
//   planı iptal  planlı gönderimler taslağa döner, anket YAYINDA kalır (K4; sahte API taslağa
//            döndürüyordu, yayındaki sürüm kilitli olduğu için yapılmadı)
//   hatırlat yalnız isimli, süren gönderimlere (her birinde tavan 3)
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { DB } from '../../../db/types.generated.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { SchedulerService } from '../../scheduler/services/scheduler.service.js';
import {
  HATIRLATMA_TAVANI,
  WaveActionsRepository,
} from '../repositories/wave-actions.repository.js';
import {
  SurveyDispatchRepository,
  type AcikGonderim,
} from '../repositories/survey-dispatch.repository.js';
import { WavesRepository } from '../repositories/waves.repository.js';

const hatalar = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'SURVEY_NOT_FOUND'),
  state: () => new ApiError(HttpStatus.CONFLICT, 'SURVEY_STATE'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

@Injectable()
export class SurveyDispatchService {
  constructor(
    private readonly repo: SurveyDispatchRepository,
    private readonly actions: WaveActionsRepository,
    private readonly waves: WavesRepository,
    private readonly audit: AuditService,
    private readonly scheduler: SchedulerService,
  ) {}

  /** Kilitli anket + açık gönderimleri üzerinde iş; durum uygun değilse 409; denetim kaydı. */
  private eylem<T>(
    user: SessionUser,
    id: string,
    izinli: string[],
    action: AuditAction,
    is: (
      trx: Kysely<DB>,
      acik: AcikGonderim[],
    ) => Promise<{ sonuc: T; meta?: Record<string, unknown> }>,
    ip: string | null,
  ): Promise<T> {
    return this.waves.transaction(async (trx) => {
      const s = await this.repo.lockSurvey(trx, user.tenantId, user.userId, id);
      if (!s) throw hatalar.notFound();
      if (!izinli.includes(s.state)) throw hatalar.state();
      const { sonuc, meta } = await is(trx, await this.repo.openWaves(trx, id));
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action,
        subjectType: 'survey',
        subjectId: id,
        meta: { title: s.title, ...meta },
        ip,
      });
      return sonuc;
    });
  }

  extend(
    user: SessionUser,
    id: string,
    deadline: string,
    ip: string | null,
    /** Doldurmayanlara SMS (yalnız isimli gönderimler, hak saymaz; Faz 5 / 5.8) */
    notify = false,
  ): Promise<void> {
    const yeni = new Date(deadline);
    return this.eylem(
      user,
      id,
      ['live'],
      'survey.extend',
      async (trx, acik) => {
        const suren = acik.filter((w) => w.state === 'sending');
        if (!suren.length) throw hatalar.state();
        const simdiki = Math.max(
          Date.now(),
          ...suren.map((w) => w.closes_at?.getTime() ?? 0),
        );
        if (Number.isNaN(yeni.getTime()) || yeni.getTime() <= simdiki) {
          throw hatalar.validation({ deadline: 'after_current' });
        }
        const uzayan = await this.repo.extend(trx, id, yeni);
        const notified = notify
          ? await this.actions.notifyExtension(trx, uzayan, yeni)
          : 0;
        return {
          sonuc: undefined,
          meta: {
            deadline: yeni.toISOString(),
            waves: uzayan.length,
            ...(notify ? { notified } : {}),
          },
        };
      },
      ip,
    );
  }

  close(user: SessionUser, id: string, ip: string | null): Promise<void> {
    return this.eylem(
      user,
      id,
      ['live'],
      'survey.close',
      async (trx, acik) => {
        for (const w of acik.filter((x) => x.state === 'scheduled'))
          await this.actions.cancel(trx, w.id);
        await this.repo.close(trx, id);
        return { sonuc: undefined };
      },
      ip,
    );
  }

  cancelSchedule(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<void> {
    return this.eylem(
      user,
      id,
      ['scheduled'],
      'survey.cancelSchedule',
      async (trx, acik) => {
        const planli = acik.filter((w) => w.state === 'scheduled');
        if (!planli.length) throw hatalar.state();
        for (const w of planli) await this.actions.cancel(trx, w.id);
        return { sonuc: undefined, meta: { waves: planli.length } };
      },
      ip,
    );
  }

  async remind(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<{ sent: number }> {
    const sonuc = await this.eylem(
      user,
      id,
      ['live'],
      'survey.remind',
      async (trx, acik) => {
        const simdi = Date.now();
        let sent = 0;
        let uygun = 0;
        for (const w of acik) {
          const acikMi =
            w.state === 'sending' &&
            w.privacy_mode === 'named' &&
            (w.closes_at?.getTime() ?? 0) > simdi;
          if (!acikMi) continue;
          const giden = await this.actions.reminderCount(trx, w.id);
          if (giden >= HATIRLATMA_TAVANI) continue;
          uygun++;
          sent += await this.actions.remind(trx, w.id, user.userId, giden + 1);
        }
        if (!uygun) throw hatalar.state();
        return { sonuc: { sent }, meta: { recipients: sent } };
      },
      ip,
    );
    this.scheduler.kick();
    return sonuc;
  }
}
