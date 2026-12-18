import { PermissionsService } from '../../auth/services/permissions.service.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
// Gönderimler ekranının iş kuralları (Faz 3 / Adım 3.6). Sözleşme: frontend/packages/api/src/waves.ts
// Hatalar: 404 WAVE_NOT_FOUND (yok ya da kişinin değil), 409 WAVE_STATE (durum uygun değil),
// 403 FORBIDDEN (anonimde alıcı listesi), 422 VALIDATION (uzatma tarihi).
//
// Durum kuralları (sahte API ile aynı):
//   durdur   sending/completed → stopped        uzat    sending/completed (bitmiş yeniden açılır)
//   hatırlat yalnız isimli + sending + açık    tekrar  operatör reddi olanlar
//   iptal    scheduled → draft (anket yayında kalır, K4)   sil  yalnız draft
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { DB } from '../../../db/types.generated.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { SchedulerService } from '../../scheduler/services/scheduler.service.js';
import {
  basarisizlikSebebi,
  basladi,
  gunluk,
  hatirlatmaKurali,
  kilitli,
  ozet,
  planliHatirlatmalar,
  yenidenGonderim,
  type WaveStatus,
} from '../lib/wave-view.js';
import {
  HATIRLATMA_ARALIGI_DK,
  HATIRLATMA_TAVANI,
  WaveActionsRepository,
} from '../repositories/wave-actions.repository.js';
import { WaveReadRepository } from '../repositories/wave-read.repository.js';
import { WavesRepository } from '../repositories/waves.repository.js';

const GUN = 86_400_000;
const DONEM_GUN: Record<string, number> = { '30d': 30, '90d': 90, year: 365 };

const hatalar = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'WAVE_NOT_FOUND'),
  state: () => new ApiError(HttpStatus.CONFLICT, 'WAVE_STATE'),
  remindTooSoon: (dk: number) =>
    new ApiError(HttpStatus.CONFLICT, 'REMIND_TOO_SOON', {
      minutes: String(dk),
    }),
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

/** Teslim durumu: "okundu" sözleşmede yok, iletildi sayılır. */
const teslim = (d: string) =>
  (d === 'read' ? 'delivered' : d) as
    'queued' | 'sent' | 'delivered' | 'failed';

@Injectable()
export class WavesService {
  constructor(
    private readonly perms: PermissionsService,
    private readonly crypto: PeopleCryptoService,
    private readonly read: WaveReadRepository,
    private readonly actions: WaveActionsRepository,
    private readonly waves: WavesRepository,
    private readonly audit: AuditService,
    private readonly scheduler: SchedulerService,
  ) {}

  /* ---------- okuma ---------- */

  async list(
    user: SessionUser,
    q: { status?: string; surveyId?: string; period?: string },
  ) {
    const status =
      q.status && q.status !== 'all' ? (q.status as WaveStatus) : undefined;
    const gun = q.period ? DONEM_GUN[q.period] : undefined;
    const [satirlar, surveys] = await Promise.all([
      this.read.list(user.tenantId, user.userId, {
        status,
        surveyId:
          q.surveyId && /^\d{1,18}$/.test(q.surveyId) ? q.surveyId : undefined,
        since: gun ? new Date(Date.now() - gun * GUN) : undefined,
      }),
      this.read.surveysWithWaves(user.tenantId, user.userId),
    ]);
    return { items: satirlar.map(ozet), surveys };
  }

  private async dalga(user: SessionUser, id: string) {
    const d = await this.read.one(user.tenantId, user.userId, id);
    if (!d) throw hatalar.notFound();
    return d;
  }

  async detail(user: SessionUser, id: string) {
    const d = await this.dalga(user, id);
    const [giden, kanallar] = await Promise.all([
      this.read.reminders(d.id),
      this.read.byChannel(d.id),
    ]);
    // Kanal başına sonuç gönderimin sırasıyla (hiç mesajı olmayan kanal sıfırla görünür)
    const kanalSonucu = d.channel_order.map(
      (c) =>
        kanallar.find((k) => k.channel === c) ?? {
          channel: c,
          queued: 0,
          sent: 0,
          delivered: 0,
          read: 0,
          failed: 0,
        },
    );
    const isimliAcik = d.privacy_mode === 'named' && !kilitli(d) && basladi(d);
    return {
      ...ozet(d),
      threshold: d.min_group,
      smsText: d.sms_text,
      emailSubject: d.email_subject,
      emailBody: d.email_body,
      reminder: hatirlatmaKurali(d),
      delivery: {
        queued: d.queued,
        sent: d.sent,
        delivered: d.delivered,
        read: d.read,
        failed: d.failed,
      },
      sendMode: d.send_mode,
      channelStats: kanalSonucu,
      reminders: [
        ...giden.map((r) => ({
          at: r.at.toISOString(),
          status: 'sent' as const,
          count: r.count,
        })),
        ...planliHatirlatmalar(d, giden.length),
      ],
      // Günlük kırılım yalnız isimlide: anonimde gün bilgisi kişi tahminine yol açabilir.
      daily: isimliAcik
        ? gunluk(d, await this.read.dailyCompleted(d.id), new Date())
        : null,
    };
  }

  async failed(user: SessionUser, id: string) {
    const d = await this.dalga(user, id);
    const access = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const scope = access.permissions.includes('people.manage') ? access.scope : null;
    // Yeniden gönderme yalnız süren ve son günü geçmemiş gönderimde (retry eylemiyle aynı kural)
    const acik =
      d.state === 'sending' && (!d.closes_at || d.closes_at.getTime() > Date.now());
    return (await this.read.failed(d.id, scope)).map((r) => ({
      personId: r.person_id,
      name: r.name,
      phoneLast4: r.channel === 'email' ? null : r.phone_last4,
      email: this.crypto.decryptEmail(r.email_enc),
      channel: r.channel,
      reason: basarisizlikSebebi(r.error_reason, r.channel),
      emailSkipped: /^email_skipped:(suppressed|channel_off|no_consent|no_email)$/.exec(r.error_code ?? '')?.[1],
      retried: r.retried,
      ...yenidenGonderim(r, acik),
    }));
  }

  /** Anonimde kimin doldurduğu hiçbir koşulda verilmez (K6). */
  async recipients(user: SessionUser, id: string) {
    const d = await this.dalga(user, id);
    if (d.privacy_mode !== 'named') throw hatalar.forbidden();
    const bitti = d.state === 'stopped' || d.state === 'completed';
    return (await this.read.people(d.id)).map((p) => ({
      personId: p.person_id,
      name: p.name,
      unit: p.unit,
      delivery: teslim(p.delivery_state),
      state:
        p.progress_state === 'completed'
          ? ('completed' as const)
          : p.progress_state === 'expired' || bitti
            ? ('expired' as const)
            : ('pending' as const),
    }));
  }

  /** Teslim listesi: anonimde de var, doldurma bilgisi taşımaz. */
  async deliveries(user: SessionUser, id: string) {
    const d = await this.dalga(user, id);
    return (await this.read.people(d.id)).map((p) => ({
      personId: p.person_id,
      name: p.name,
      unit: p.unit,
      delivery: teslim(p.delivery_state),
    }));
  }

  /* ---------- eylemler ---------- */

  /** Kilitli satır üzerinde iş + denetim kaydı; durum uygun değilse 409. */
  private async eylem<T>(
    user: SessionUser,
    id: string,
    izinli: readonly string[],
    action: AuditAction,
    is: (
      trx: Kysely<DB>,
      w: {
        state: string;
        privacy_mode: string;
        closes_at: Date | null;
        survey_id: string;
        name: string;
      },
    ) => Promise<{ sonuc: T; meta?: Record<string, unknown> }>,
    ip: string | null,
  ): Promise<T> {
    return this.waves.transaction(async (trx) => {
      const w = await this.actions.lock(trx, user.tenantId, user.userId, id);
      if (!w) throw hatalar.notFound();
      if (!izinli.includes(w.state)) throw hatalar.state();
      const { sonuc, meta } = await is(trx, w);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action,
        subjectType: 'wave',
        subjectId: id,
        meta: { name: w.name, ...meta },
        ip,
      });
      return sonuc;
    });
  }

  stop(user: SessionUser, id: string, ip: string | null): Promise<void> {
    return this.eylem(
      user,
      id,
      ['sending', 'completed'],
      'wave.stop',
      async (trx, w) => {
        await this.actions.stop(trx, id, w.survey_id);
        return { sonuc: undefined };
      },
      ip,
    );
  }

  extend(
    user: SessionUser,
    id: string,
    endAt: string,
    ip: string | null,
    /** Doldurmayanlara SMS (yalnız isimli, hak saymaz; Faz 5 / 5.8) */
    notify = false,
  ): Promise<void> {
    const yeni = new Date(endAt);
    return this.eylem(
      user,
      id,
      ['sending', 'completed'],
      'wave.extend',
      async (trx, w) => {
        const taban = Math.max(Date.now(), w.closes_at?.getTime() ?? 0);
        if (Number.isNaN(yeni.getTime()) || yeni.getTime() <= taban)
          throw hatalar.validation({ endAt: 'after_current' });
        await this.actions.extend(trx, id, w.survey_id, yeni);
        const notified = notify
          ? await this.actions.notifyExtension(trx, [id], yeni)
          : 0;
        return {
          sonuc: undefined,
          meta: { endAt: yeni.toISOString(), ...(notify ? { notified } : {}) },
        };
      },
      ip,
    );
  }

  async remindNow(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<{ sent: number }> {
    const sonuc = await this.eylem(
      user,
      id,
      ['sending'],
      'wave.remind',
      async (trx, w) => {
        const acik = !w.closes_at || w.closes_at.getTime() > Date.now();
        if (w.privacy_mode !== 'named' || !acik) throw hatalar.state();
        const giden = await this.actions.reminderCount(trx, id);
        if (giden >= HATIRLATMA_TAVANI) throw hatalar.state();
        // Dalga satırı kilitli (eylem): ikinci basış ilki bitince gelir ve burada durur
        const gecen = await this.actions.minutesSinceReminder(trx, id);
        if (gecen != null && gecen < HATIRLATMA_ARALIGI_DK)
          throw hatalar.remindTooSoon(Math.ceil(HATIRLATMA_ARALIGI_DK - gecen));
        const sent = await this.actions.remind(trx, id, user.userId, giden + 1);
        return { sonuc: { sent }, meta: { recipients: sent } };
      },
      ip,
    );
    this.scheduler.kick();
    return sonuc;
  }

  async retry(
    user: SessionUser,
    id: string,
    personIds: string[],
    ip: string | null,
  ): Promise<{ queued: number }> {
    const sonuc = await this.eylem(
      user,
      id,
      ['sending'],
      'wave.retry',
      async (trx, w) => {
        // Son günü geçmiş gönderimde link işlemez: yeniden gönderilmez
        if (w.closes_at && w.closes_at.getTime() <= Date.now()) throw hatalar.state();
        // Listedeki kararla aynı: gönderilecek kanalı olmayan / pasif kişi kuyruğa alınmaz
        const istenen = new Set(personIds);
        const uygun = (await this.read.failed(id, null))
          .filter((r) => istenen.has(r.person_id) && yenidenGonderim(r, true).block === null)
          .map((r) => r.person_id);
        const queued = await this.actions.retry(trx, id, uygun);
        return { sonuc: { queued }, meta: { queued, requested: personIds.length } };
      },
      ip,
    );
    this.scheduler.kick();
    return sonuc;
  }

  cancel(user: SessionUser, id: string, ip: string | null): Promise<void> {
    return this.eylem(
      user,
      id,
      ['scheduled'],
      'wave.cancel',
      async (trx) => {
        await this.actions.cancel(trx, id);
        return { sonuc: undefined };
      },
      ip,
    );
  }

  remove(user: SessionUser, id: string, ip: string | null): Promise<void> {
    return this.eylem(
      user,
      id,
      ['draft'],
      'wave.delete',
      async (trx) => {
        await this.actions.remove(trx, id);
        return { sonuc: undefined };
      },
      ip,
    );
  }
}
