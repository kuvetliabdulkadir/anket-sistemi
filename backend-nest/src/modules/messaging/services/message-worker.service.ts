// Kuyruk işleyicisi: sırası gelen davet ve hatırlatma mesajlarını (SMS / WhatsApp) gönderir.
// Zamanlayıcı (Adım 3.3) bunu dakikada bir çağırır; testler doğrudan çağırır.
//
// Her mesaj için sıra:
//   1. Artık gerek yoksa (gönderim durdu, anket dolduruldu) kuyruktan silinir.
//   1b. WhatsApp mesajıysa kanal o anki duruma göre seçilir (lib/channel-choice.ts): uygun değilse
//       aynı satır SMS'e çevrilir ya da (yalnız WhatsApp kuralında) başarısız olur. 5.9
//   2. Kişi pasif / SMS izni yok / kara listede / telefonu yok → başarısız (tekrar denenmez).
//   3. Link özeti yazılır, metin üretilir, sürücüye verilir.
//   4. Geçici hata → artan aralıkla tekrar (en çok 3 deneme); kalıcı hata → başarısız.
//      WhatsApp'ta yok → numara 90 gün WhatsApp'a kapanır; kural izin veriyorsa SMS yedeği kuyruğa girer.
import { Inject, Injectable, Logger } from '@nestjs/common';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import {
  EN_COK_DENEME,
  VARSAYILAN_METIN,
  bekleme,
  smsMetni,
} from '../lib/sms-text.js';
import {
  WA_ENGEL_GUN,
  kanalSec,
  smsYedegiGerekir,
  waDegiskenleri,
} from '../lib/channel-choice.js';
import {
  SMS_DRIVER,
  SmsSendError,
  WHATSAPP_DRIVER,
  WaSendError,
  type KuyrukTuru,
  type SmsDriver,
  type WhatsappDriver,
} from '../messaging.types.js';
import {
  MessageQueueRepository,
  type KuyrukMesaji,
} from '../repositories/message-queue.repository.js';
import { InviteTokenService } from './invite-token.service.js';

const uretim = () => process.env.NODE_ENV === 'production';

/** Kara liste sebebi sözleşmedeki başarısızlık sebebine çevrilir. */
const KARA_LISTE_SEBEBI: Record<string, string> = {
  invalid_number: 'invalid_number',
};

@Injectable()
export class MessageWorkerService {
  private readonly log = new Logger('MesajKuyrugu');

  constructor(
    private readonly repo: MessageQueueRepository,
    private readonly tokens: InviteTokenService,
    private readonly crypto: PeopleCryptoService,
    @Inject(SMS_DRIVER) private readonly driver: SmsDriver,
    @Inject(WHATSAPP_DRIVER) private readonly wa: WhatsappDriver,
  ) {}

  /** Bir tur: en çok `adet` mesaj. `kiraci` yalnız testlerde (başka kurumun kuyruğuna dokunmasın). */
  async processBatch(
    adet = 50,
    kiraci: string | null = null,
  ): Promise<KuyrukTuru> {
    const tur: KuyrukTuru = { sent: 0, failed: 0, retried: 0, dropped: 0 };
    for (const m of await this.repo.claim(adet, kiraci)) {
      tur[await this.processOne(m)]++;
    }
    return tur;
  }

  private async processOne(m: KuyrukMesaji): Promise<keyof KuyrukTuru> {
    // 1. Gerek kalmadı mı?
    if (
      m.wave_state !== 'sending' ||
      m.progress_state === 'completed' ||
      m.progress_state === 'expired'
    ) {
      await this.repo.drop(m.id);
      return 'dropped';
    }

    // 1b. Kanal (5.9): WhatsApp kuyruğa girdiyse şimdi uygun mu?
    let kanal: 'sms' | 'whatsapp' = 'sms';
    if (m.channel === 'whatsapp') {
      const secim = kanalSec({
        politika: m.channel_policy,
        // Üretimde Meta hesabı şart: yoksa mesaj sahte sürücüde "gönderildi" sayılıp kaybolurdu
        waAcik: m.wa_enabled && (m.wa_account || !uretim()),
        waOk: m.wa_ok,
        waSablonHazir: m.wa_template_name !== null,
        waEngelli: m.wa_suppression !== null,
      });
      if (!secim) {
        await this.repo.markFailed(m, m.wa_suppression ?? 'no_consent');
        return 'failed';
      }
      if (secim === 'sms') {
        await this.repo.switchToSms(m.id);
        m = { ...m, channel: 'sms' };
      }
      kanal = secim;
    }

    // 2. Gönderilebilir mi?
    const engel =
      kanal === 'sms' ? this.engel(m) : m.person_active ? null : 'no_consent';
    if (engel) {
      await this.repo.markFailed(m, engel);
      return 'failed';
    }
    const telefon = this.telefon(m);
    if (!telefon) {
      await this.repo.markFailed(m, 'no_phone');
      return 'failed';
    }

    // 3. Link.
    const { token, hash } = this.tokens.token(m.invitation_id, m.token_ver);
    await this.repo.setTokenHash(m.invitation_id, m.token_ver, hash);
    const link = this.tokens.link(token);

    // 4. Gönder.
    return kanal === 'sms'
      ? this.smsGonder(m, telefon, link)
      : this.waGonder(m, telefon, link);
  }

  private async smsGonder(
    m: KuyrukMesaji,
    telefon: string,
    link: string,
  ): Promise<keyof KuyrukTuru> {
    const metin = smsMetni(m.body ?? VARSAYILAN_METIN[m.kind], {
      ad: m.first_name,
      anketAdi: m.survey_title,
      sonTarih: m.closes_at,
      link,
    });
    try {
      const sonuc = await this.driver.send({
        to: telefon,
        text: metin,
        ref: m.idem_key,
        tenantId: m.tenant_id,
      });
      await this.repo.markSent(
        m.id,
        m.invitation_id,
        sonuc.providerMsgId,
        sonuc.segments,
        sonuc.accountId ?? null,
      );
      return 'sent';
    } catch (e) {
      // Beklenmeyen hata (ağ kopması vb.) geçici sayılır.
      const hata =
        e instanceof SmsSendError ? e : new SmsSendError('temporary', true);
      if (!(e instanceof SmsSendError))
        this.log.warn(`Mesaj ${m.id}: ${(e as Error).message}`);
      if (hata.retryable && m.attempts < EN_COK_DENEME) {
        await this.repo.postpone(m.id, bekleme(m.attempts), hata.reason);
        return 'retried';
      }
      await this.repo.markFailed(
        m,
        hata.reason === 'temporary' ? 'operator_rejected' : hata.reason,
      );
      return 'failed';
    }
  }

  /** Şablonlu WhatsApp mesajı; parça sayısı yok (segments NULL). */
  private async waGonder(
    m: KuyrukMesaji,
    telefon: string,
    link: string,
  ): Promise<keyof KuyrukTuru> {
    try {
      const sonuc = await this.wa.send({
        to: telefon,
        template: { name: m.wa_template_name!, lang: m.wa_lang ?? 'tr' },
        params: waDegiskenleri({
          ad: m.first_name,
          anketAdi: m.survey_title,
          link,
        }),
        ref: m.idem_key,
        tenantId: m.tenant_id,
      });
      await this.repo.markSent(
        m.id,
        m.invitation_id,
        sonuc.providerMsgId,
        null,
        sonuc.accountId ?? null,
      );
      return 'sent';
    } catch (e) {
      const hata =
        e instanceof WaSendError ? e : new WaSendError('temporary', true);
      if (!(e instanceof WaSendError))
        this.log.warn(`Mesaj ${m.id}: ${(e as Error).message}`);
      if (hata.retryable && m.attempts < EN_COK_DENEME) {
        await this.repo.postpone(m.id, bekleme(m.attempts), hata.reason);
        return 'retried';
      }
      const sebep =
        hata.reason === 'temporary' ? 'operator_rejected' : hata.reason;
      if (sebep === 'not_on_whatsapp')
        await this.repo.suppressWhatsapp(m, WA_ENGEL_GUN);
      await this.repo.markFailed(m, sebep);
      if (smsYedegiGerekir(m.channel_policy, sebep))
        await this.repo.queueSmsFallback(m);
      return 'failed';
    }
  }

  private engel(m: KuyrukMesaji): string | null {
    if (!m.person_active || !m.sms_ok) return 'no_consent';
    if (m.suppression) return KARA_LISTE_SEBEBI[m.suppression] ?? 'no_consent';
    return null;
  }

  /** Şifreli numara; açılamazsa (bozuk kayıt) telefon yok sayılır. */
  private telefon(m: KuyrukMesaji): string | null {
    if (!m.phone_enc) return null;
    try {
      return this.crypto.decryptPhone(m.phone_enc);
    } catch {
      return null;
    }
  }
}
