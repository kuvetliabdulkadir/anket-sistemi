// Kuralın olay kaydı, istatistiği, takip listesi ve test SMS'i (Faz 3 / 3.11d).
//
// Takip listesi (Faz 4 / 4.11, K17-a): "İletişime geçelim mi?" sorusuna Evet diyen müşteriler
// (satır doldurmada yazılır). Yetki: customer.followup (hassas → 2FA). Her açılış ve güncelleme
// denetim kaydına yazılır; not metni kayda yazılmaz. Gerekçe kapısı yok (20 Kasım kullanıcı kararı).
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { ornekEk } from '../../messaging/lib/message-vars.js';
import { smsMetni } from '../../messaging/lib/sms-text.js';
import {
  SMS_DRIVER,
  SmsSendError,
  type SmsDriver,
} from '../../messaging/messaging.types.js';
import { InviteTokenService } from '../../messaging/services/invite-token.service.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import { AutomationActivityRepository } from '../repositories/automation-activity.repository.js';
import { AutomationsRepository } from '../repositories/automations.repository.js';
import { AutomationsService } from './automations.service.js';
import { EventTypesService } from './event-types.service.js';

const TEST_SAATLIK_SINIR = 5;

@Injectable()
export class AutomationActivityService {
  constructor(
    private readonly rules: AutomationsService,
    private readonly repo: AutomationActivityRepository,
    private readonly rulesRepo: AutomationsRepository,
    private readonly audit: AuditService,
    private readonly types: EventTypesService,
    private readonly tokens: InviteTokenService,
    private readonly crypto: PeopleCryptoService,
    @Inject(SMS_DRIVER) private readonly driver: SmsDriver,
  ) {}

  async events(user: SessionUser, id: string) {
    await this.rules.bul(user, id);
    const adlar = await this.types.labels(user.tenantId);
    return (await this.repo.events(id)).map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      eventLabel: adlar.get(r.event_type) ?? r.event_type,
      customer: r.customer,
      phoneMasked: r.last4 ? `•• ${r.last4}` : '—',
      dealer: r.dealer ?? '—',
      result: r.result,
      skipReason: r.skip_reason,
      followUp: r.follow_up,
    }));
  }

  async stats(user: SessionUser, id: string, period: 'week' | 'month') {
    await this.rules.bul(user, id);
    return this.repo.stats(id, period === 'month' ? 30 : 7);
  }

  async followUps(user: SessionUser, id: string, ip: string | null) {
    await this.rules.bul(user, id);
    const satirlar = await this.repo.takipler(id);
    const cevaplar = satirlar.map((s) => s.response_id);
    const [puanlar, yorumlar] = await Promise.all([
      this.repo.takipPuanlari(cevaplar),
      this.repo.takipYorumlari(cevaplar),
    ]);
    await this.kaydet(
      user,
      id,
      'followUp.opened',
      { count: satirlar.length },
      ip,
    );
    return satirlar.map((s) => ({
      id: s.id,
      customer: s.customer,
      phoneMasked: s.last4 ? `•• ${s.last4}` : '—',
      dealer: s.dealer ?? '—',
      txDate: s.tx,
      scores: puanlar
        .filter((p) => p.response_id === s.response_id)
        .map((p) => ({
          label: p.text,
          value: p.value,
          max: p.type === 'nps' ? 10 : 5,
        })),
      comment: yorumlar.get(s.response_id) ?? null,
      low: s.low,
      status: s.status,
      note: s.note,
    }));
  }

  async updateFollowUp(
    user: SessionUser,
    id: string,
    rowId: string,
    patch: { status?: 'new' | 'called' | 'resolved'; note?: string },
    ip: string | null,
  ): Promise<void> {
    await this.rules.bul(user, id);
    const ok =
      /^\d{1,18}$/.test(rowId) &&
      (await this.repo.takipGuncelle(id, rowId, user.userId, patch));
    if (!ok) throw new ApiError(HttpStatus.NOT_FOUND, 'FOLLOWUP_NOT_FOUND');
    await this.kaydet(
      user,
      id,
      'followUp.updated',
      {
        followUp: rowId,
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.note !== undefined ? { noteChanged: true } : {}),
      },
      ip,
    );
  }

  private async kaydet(
    user: SessionUser,
    ruleId: string,
    action: 'followUp.opened' | 'followUp.updated',
    meta: Record<string, unknown>,
    ip: string | null,
  ): Promise<void> {
    await this.rulesRepo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action,
        subjectType: 'automation',
        subjectId: ruleId,
        meta,
        ip,
      }),
    );
  }

  /** Kuralın SMS metniyle kendi numarasına tek SMS; link örnektir (çalışmaz). Saatte en çok 5. */
  async testEvent(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<void> {
    const k = await this.rules.bul(user, id);
    const tel = await this.repo.userPhone(user.userId);
    if (!tel)
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
        phone: 'missing',
      });
    if (
      (await this.repo.testCountLastHour(user.userId)) >= TEST_SAATLIK_SINIR
    ) {
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', {
        minutes: '60',
      });
    }
    const numara = this.crypto.decryptPhone(tel);
    const metin = smsMetni(k.config.smsText || '{link}', {
      ad: user.name.split(' ')[0] ?? user.name,
      anketAdi: await this.repo.surveyTitle(k.survey_id),
      sonTarih: new Date(Date.now() + (k.config.linkDays ?? 7) * 86_400_000),
      link: this.tokens.link('ornek-test-linki'),
      ...ornekEk(''),
    });
    const idemKey = `test:${randomUUID()}`;
    let hata: string | undefined;
    let providerMsgId: string | undefined;
    try {
      providerMsgId = (
        await this.driver.send({
          to: numara,
          text: metin,
          ref: idemKey,
          tenantId: user.tenantId,
        })
      ).providerMsgId;
    } catch (e) {
      hata = e instanceof SmsSendError ? e.reason : 'temporary';
    }
    await this.repo.logTest({
      userId: user.userId,
      toBidx: this.crypto.phoneIndex(numara),
      idemKey,
      ok: !hata,
      providerMsgId,
      hata,
    });
    await this.rulesRepo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'automation.test',
        subjectType: 'automation',
        subjectId: id,
        meta: { ok: !hata },
        ip,
      }),
    );
    if (hata)
      throw new ApiError(HttpStatus.BAD_GATEWAY, 'SMS_FAILED', {
        reason: hata,
      });
  }
}
