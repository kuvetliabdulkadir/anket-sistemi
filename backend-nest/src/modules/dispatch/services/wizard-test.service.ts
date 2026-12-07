// Sihirbazın test gönderimleri: kullanıcının kendi telefonuna test SMS'i, kendi e-postasına test daveti.
// Sonuçlara karışmaz, link çalışmaz (örnek). İki kanal ortak saatlik sınırı paylaşır.
// Uçlar: POST /waves/test, POST /waves/test-email (WizardController).
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../../audit/audit.service.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  epostaMetni,
  epostaMetniHatasi,
} from '../../messaging/lib/email-override.js';
import { davetPostasi } from '../../messaging/lib/invite-mail.js';
import { ornekEk } from '../../messaging/lib/message-vars.js';
import { MailSendError } from '../../mail/mail.types.js';
import { MailService } from '../../mail/services/mail.service.js';
import { smsMetni } from '../../messaging/lib/sms-text.js';
import {
  SMS_DRIVER,
  SmsSendError,
  type SmsDriver,
} from '../../messaging/messaging.types.js';
import { InviteTokenService } from '../../messaging/services/invite-token.service.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import type { TestEmailDto, TestSmsDto } from '../dto/wave.dto.js';
import { metinDenetle } from '../lib/wave-rules.js';
import { ayar, hatalar } from '../lib/wizard-errors.js';
import { WavesRepository } from '../repositories/waves.repository.js';

/** Bir saatte en çok test SMS'i (kötüye kullanım ve kredi israfına karşı). */
const TEST_SAATLIK_SINIR = 5;

@Injectable()
export class WizardTestService {
  constructor(
    private readonly repo: WavesRepository,
    private readonly audit: AuditService,
    private readonly tokens: InviteTokenService,
    private readonly crypto: PeopleCryptoService,
    @Inject(SMS_DRIVER) private readonly driver: SmsDriver,
    private readonly posta: MailService,
  ) {}

  /** Kendi telefonuna tek SMS; sonuçlara karışmaz. Link çalışmaz (örnek). */
  async sendTest(
    user: SessionUser,
    b: TestSmsDto,
    ip: string | null,
  ): Promise<void> {
    const [anket] = await this.repo.ownSurveys(
      user.tenantId,
      user.userId,
      b.surveyId,
    );
    if (!anket) throw hatalar.surveyNotFound();
    const mHata = metinDenetle(b.smsText);
    if (mHata) throw hatalar.validation({ smsText: mHata });
    const tel = await this.repo.userPhone(user.userId);
    if (!tel.phone_enc) throw hatalar.validation({ phone: 'missing' });
    if ((await this.repo.testCountLastHour(user.userId)) >= TEST_SAATLIK_SINIR)
      throw hatalar.rateLimited();

    const numara = this.crypto.decryptPhone(tel.phone_enc);
    const gun =
      typeof ayar(anket).defaultDays === 'number'
        ? (ayar(anket).defaultDays as number)
        : 14;
    const metin = smsMetni(b.smsText!.trim(), {
      ad: user.name.split(' ')[0] ?? user.name,
      anketAdi: anket.title,
      sonTarih: new Date(Date.now() + gun * 86_400_000),
      link: this.tokens.link('ornek-test-linki'),
      ...ornekEk(''),
    });
    const idemKey = `test:${randomUUID()}`;
    let sonuc: { providerMsgId: string; segments: number } | { hata: string };
    try {
      sonuc = await this.driver.send({
        to: numara,
        text: metin,
        ref: idemKey,
        tenantId: user.tenantId,
      });
    } catch (e) {
      sonuc = { hata: e instanceof SmsSendError ? e.reason : 'temporary' };
    }
    await this.repo.insertTestMessage({
      userId: user.userId,
      toBidx: this.crypto.phoneIndex(numara),
      idemKey,
      sonuc,
    });
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'wave.test',
        subjectType: 'survey',
        subjectId: anket.id,
        meta: { survey: anket.title, ok: !('hata' in sonuc) },
        ip,
      }),
    );
    if ('hata' in sonuc) throw hatalar.smsFailed(sonuc.hata);
  }

  /** Kendi e-postasına test daveti (6. adım): seçilen e-posta şablonuyla ya da yerleşik metinle. */
  async sendTestEmail(
    user: SessionUser,
    b: TestEmailDto,
    ip: string | null,
  ): Promise<void> {
    const [anket] = await this.repo.ownSurveys(
      user.tenantId,
      user.userId,
      b.surveyId,
    );
    if (!anket) throw hatalar.surveyNotFound();
    if (!user.email) throw hatalar.validation({ email: 'missing' });
    if (!(await this.posta.hazirMi(user.tenantId)))
      throw hatalar.validation({ channels: 'email_disabled' });
    const metinHata = epostaMetniHatasi(b.emailSubject, b.emailBody);
    if (metinHata) throw hatalar.validation(metinHata);
    // Gönderim bazında düzenlenen metin varsa şablonun yerine geçer
    let sablon: { subject: string; body: string } | null = epostaMetni(
      b.emailSubject,
      b.emailBody,
    );
    if (!sablon && b.emailTemplateId) {
      if (
        !(await this.repo.channelTemplateOk(
          user.tenantId,
          user.userId,
          'email',
          b.emailTemplateId,
        ))
      )
        throw hatalar.validation({ emailTemplateId: 'template' });
      const g = await this.repo.templateBody(b.emailTemplateId);
      if (g?.subject) sablon = { subject: g.subject, body: g.body };
    }
    if ((await this.repo.testCountLastHour(user.userId)) >= TEST_SAATLIK_SINIR)
      throw hatalar.rateLimited();

    const gun =
      typeof ayar(anket).defaultDays === 'number'
        ? (ayar(anket).defaultDays as number)
        : 14;
    const p = davetPostasi({
      tur: 'invite',
      ad: user.name.split(' ')[0] ?? user.name,
      anketAdi: anket.title,
      kurum: '',
      link: this.tokens.link('ornek-test-linki'),
      sonTarih: new Date(Date.now() + gun * 86_400_000),
      sablon,
      ek: ornekEk(''),
    });
    const idemKey = `test:${randomUUID()}`;
    let sonuc: { providerMsgId: string; segments: number } | { hata: string };
    try {
      const r = await this.posta.send({
        to: user.email,
        ...p,
        subject: `[Test] ${p.subject}`,
        tenantId: user.tenantId,
      });
      sonuc = { providerMsgId: r.messageId, segments: 0 };
    } catch (e) {
      sonuc = { hata: e instanceof MailSendError ? e.code : 'SEND_FAILED' };
    }
    await this.repo.insertTestMessage({
      userId: user.userId,
      channel: 'email',
      toBidx: this.crypto.emailIndex(user.email),
      idemKey,
      sonuc,
    });
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'wave.test',
        subjectType: 'survey',
        subjectId: anket.id,
        meta: { survey: anket.title, channel: 'email', ok: !('hata' in sonuc) },
        ip,
      }),
    );
    if ('hata' in sonuc) throw hatalar.validation({ email: 'send_failed' });
  }
}
