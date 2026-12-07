// Tekrarlayan gönderim (Faz 6 / 6.6, plan K10–K14, G8–G11).
//
// Zamanlayıcı adımı (açılışta SchedulerService'e kaydolur; modül döngüsü olmasın diye):
//   vadesi gelen her tanım için dönem gönderimi sihirbazla AYNI kodla açılır (WizardService.donemAc):
//   - tanımlayan pasifse ya da izni / kapsamı artık yetmiyorsa → DURAKLAT ('permission', G9)
//   - anket silindi / arşivlendi / yayında değil → DURAKLAT ('survey', K12)
//   - kitle eşik altı / boş, kanal kapalı … → o dönem ATLANIR (sebep kaydedilir), tekrarlama sürer (G10)
//   - sunucu uzun süre kapalı kaldıysa süresi geçmiş dönem açılmaz; şimdiden sonraki ilk döneme geçilir
// Yönetim: liste, detay (dönemler), duraklat, sürdür (kaçan dönemler topluca açılmaz), bitir, bitiş koşulu.
import {
  HttpStatus,
  Injectable,
  Logger,
  type OnModuleInit,
} from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { SchedulerService } from '../../scheduler/services/scheduler.service.js';
import type { WaveBodyDto } from '../dto/wave.dto.js';
import {
  donemAdi,
  ilerleyenDonem,
  sonrakiDonem,
  takvimHatasi,
  type Takvim,
} from '../lib/recurrence-rules.js';
import {
  RecurrencesRepository,
  type TekrarSatiri,
} from '../repositories/recurrences.repository.js';
import { RecurrenceNotifyService } from './recurrence-notify.service.js';
import { WizardService } from './wizard.service.js';

const hata = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'RECURRENCE_NOT_FOUND'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
  state: () => new ApiError(HttpStatus.CONFLICT, 'RECURRENCE_STATE'),
};

const takvimi = (r: TekrarSatiri): Takvim => ({
  cadence: r.cadence,
  everyWeeks: r.every_weeks,
  startOn: r.start_on,
  sendTime: r.send_time,
});
const bitisi = (r: TekrarSatiri) => ({
  endsOn: r.ends_on,
  maxRuns: r.max_runs,
});

/** Duraklatma gerektiren hata kodları (kalıcı); diğerleri yalnız o dönemi atlatır. */
const DURAKLAT: Record<string, 'permission' | 'survey'> = {
  FORBIDDEN: 'permission',
  SURVEY_NOT_FOUND: 'survey',
  SURVEY_NOT_PUBLISHED: 'survey',
};

@Injectable()
export class RecurrenceService implements OnModuleInit {
  private readonly log = new Logger('Tekrarlama');

  constructor(
    private readonly repo: RecurrencesRepository,
    private readonly wizard: WizardService,
    private readonly scheduler: SchedulerService,
    private readonly audit: AuditService,
    private readonly bildirim: RecurrenceNotifyService,
  ) {}

  onModuleInit(): void {
    this.scheduler.adimEkle((simdi, kiraci) => this.tur(simdi, kiraci));
  }

  /** Zamanlayıcı adımı. Döner: işlenen (açılan + atlanan) dönem sayısı. */
  async tur(simdi = new Date(), kiraci: string | null = null): Promise<number> {
    let n = 0;
    for (const r of await this.repo.due(simdi, kiraci)) {
      try {
        if (await this.donem(r, simdi)) n++;
      } catch (e) {
        this.log.error(`Tekrarlama ${r.id}: ${(e as Error).message}`);
      }
    }
    return n;
  }

  /** Bir dönem: aç ya da atla ya da duraklat. Döner: dönem ilerledi mi. */
  private async donem(r: TekrarSatiri, simdi: Date): Promise<boolean> {
    const takvim = takvimi(r);
    const bitis = bitisi(r);
    const no = r.runs_done + 1;
    const opens = r.next_run_at!;
    const closes = new Date(opens.getTime() + r.open_days * 86_400_000);

    if (!r.creator_active) return this.duraklat(r, 'permission');
    if (r.survey_deleted || r.survey_state === 'archived')
      return this.duraklat(r, 'survey');

    // Uzun kesinti: dönemin süresi zaten bitmişse açılmaz; şimdiden sonraki ilk döneme geçilir
    if (closes.getTime() <= simdi.getTime()) {
      const s = ilerleyenDonem(takvim, no, bitis, simdi);
      const ilerledi = await this.repo.advance(
        r.id,
        r.runs_done,
        s ? s.n : no,
        s?.at ?? null,
        'missed',
      );
      if (ilerledi) await this.bildirim.atlandi(r, no, 'missed');
      return ilerledi;
    }

    let hataKodu: string | null = null;
    try {
      await this.wizard.donemAc(
        {
          userId: r.created_by,
          tenantId: r.tenant_id,
          isSuperAdmin: r.creator_super,
        },
        { ...(r.template as unknown as WaveBodyDto), startAt: null, endAt: '' },
        {
          ad: donemAdi(r.name, no),
          opens,
          closes,
          recurrence: { id: r.id, periodNo: no },
        },
      );
    } catch (e) {
      if (e instanceof ApiError) {
        const g = e.getResponse() as { code: string; fields?: Record<string, string> };
        const kalici = DURAKLAT[g.code];
        if (kalici) return this.duraklat(r, kalici);
        hataKodu = g.fields
          ? `${g.code}:${Object.values(g.fields).join(',')}`
          : g.code;
      } else if ((e as { code?: string }).code === '23505') {
        // Bu dönem başka bir turda açılmış (tekillik): yalnız ilerlet
      } else throw e;
    }
    const s = sonrakiDonem(takvim, no, bitis);
    const ilerledi = await this.repo.advance(
      r.id,
      r.runs_done,
      no,
      s?.at ?? null,
      hataKodu,
    );
    // Atlanan dönem: tanımlayana haber (yalnız dönemi ilerleten tur gönderir)
    if (ilerledi && hataKodu) await this.bildirim.atlandi(r, no, hataKodu);
    return ilerledi;
  }

  private async duraklat(
    r: TekrarSatiri,
    sebep: 'permission' | 'survey',
  ): Promise<boolean> {
    const duraklatildi = await this.repo.pause(null, r.id, sebep);
    this.log.warn(`Tekrarlama ${r.id} duraklatıldı: ${sebep}`);
    if (duraklatildi) await this.bildirim.duraklatildi(r, sebep);
    return false;
  }

  // --- Yönetim uçları (dispatch.send; yalnız kendi tanımı, süper yönetici hepsi) ---

  private async sahip(user: SessionUser, id: string): Promise<TekrarSatiri> {
    const r = await this.repo.get(user.tenantId, id);
    if (!r || (!user.isSuperAdmin && r.created_by !== user.userId))
      throw hata.notFound();
    return r;
  }

  private gorunum(r: TekrarSatiri) {
    return {
      id: r.id,
      name: r.name,
      survey: { id: r.survey_id, title: r.survey_title },
      owner: r.creator_name,
      status: r.status,
      pauseReason: r.pause_reason,
      cadence: r.cadence,
      everyWeeks: r.every_weeks,
      startOn: r.start_on,
      sendTime: r.send_time,
      openDays: r.open_days,
      endsOn: r.ends_on,
      maxRuns: r.max_runs,
      runsDone: r.runs_done,
      nextRunAt: r.next_run_at?.toISOString() ?? null,
      lastError: r.last_error,
      lastRunAt: r.last_run_at?.toISOString() ?? null,
      privacy: (r.template.privacy as string) ?? 'anonymous',
      waveCount: r.wave_count,
      createdAt: r.created_at.toISOString(),
    };
  }

  async list(user: SessionUser) {
    return (
      await this.repo.list(user.tenantId, user.userId, user.isSuperAdmin)
    ).map((r) => this.gorunum(r));
  }

  async get(user: SessionUser, id: string) {
    const r = await this.sahip(user, id);
    const dalgalar = await this.repo.waves(r.id);
    return {
      ...this.gorunum(r),
      waves: dalgalar.map((w) => ({
        id: w.id,
        name: w.name,
        periodNo: w.period_no,
        status: w.state,
        startAt: w.opens_at?.toISOString() ?? null,
        endAt: w.closes_at?.toISOString() ?? null,
        recipients: w.recipient_ct,
      })),
    };
  }

  async pause(user: SessionUser, id: string, ip: string | null) {
    const r = await this.sahip(user, id);
    if (r.status !== 'active') throw hata.state();
    await this.repo.transaction(async (trx) => {
      await this.repo.pause(trx, r.id, 'manual');
      await this.kaydet(trx, user, 'recurrence.pause', r, ip);
    });
    return this.get(user, id);
  }

  /** Sürdür: kaçan dönemler topluca açılmaz; şimdiden sonraki ilk dönem (atlananlar sayılır). */
  async resume(user: SessionUser, id: string, ip: string | null) {
    const r = await this.sahip(user, id);
    if (r.status !== 'paused') throw hata.state();
    const s = ilerleyenDonem(takvimi(r), r.runs_done, bitisi(r), new Date());
    await this.repo.transaction(async (trx) => {
      await this.repo.resume(trx, r.id, s ? s.n : r.runs_done, s?.at ?? null);
      await this.kaydet(trx, user, 'recurrence.resume', r, ip);
    });
    return this.get(user, id);
  }

  async end(user: SessionUser, id: string, ip: string | null) {
    const r = await this.sahip(user, id);
    if (r.status === 'ended') throw hata.state();
    await this.repo.transaction(async (trx) => {
      await this.repo.end(trx, r.id);
      await this.kaydet(trx, user, 'recurrence.end', r, ip);
    });
    return this.get(user, id);
  }

  /** Bitiş koşulunu değiştirir (G11). Etkinse sıradaki dönem yeniden hesaplanır. */
  async setEnd(
    user: SessionUser,
    id: string,
    b: { endsOn?: string | null; maxRuns?: number | null },
    ip: string | null,
  ) {
    const r = await this.sahip(user, id);
    if (r.status === 'ended') throw hata.state();
    const endsOn = b.endsOn || null;
    const maxRuns = b.maxRuns ?? null;
    const f = takvimHatasi({
      cadence: r.cadence,
      everyWeeks: r.every_weeks,
      openDays: r.open_days,
      endsOn,
      maxRuns,
      startOn: r.start_on,
    });
    if (maxRuns !== null && maxRuns < r.runs_done) f.maxRuns = 'below_done';
    if (Object.keys(f).length) throw hata.validation(f);
    const next =
      r.status === 'active'
        ? (sonrakiDonem(takvimi(r), r.runs_done, { endsOn, maxRuns })?.at ??
          null)
        : r.next_run_at;
    await this.repo.transaction(async (trx) => {
      await this.repo.setEnd(trx, r.id, endsOn, maxRuns, next);
      await this.kaydet(trx, user, 'recurrence.update', r, ip);
    });
    return this.get(user, id);
  }

  private kaydet(
    trx: Parameters<AuditService['append']>[0],
    user: SessionUser,
    action:
      | 'recurrence.pause'
      | 'recurrence.resume'
      | 'recurrence.end'
      | 'recurrence.update',
    r: TekrarSatiri,
    ip: string | null,
  ) {
    return this.audit.append(trx, {
      tenantId: user.tenantId,
      actorId: user.userId,
      action,
      subjectType: 'recurrence',
      subjectId: r.id,
      meta: { name: r.name, survey: r.survey_title },
      ip,
    });
  }
}
