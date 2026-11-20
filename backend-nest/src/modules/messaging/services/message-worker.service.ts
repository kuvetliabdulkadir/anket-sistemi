// Kuyruk işleyicisi: sırası gelen davet ve hatırlatma SMS'lerini gönderir.
// Zamanlayıcı (Adım 3.3) bunu dakikada bir çağırır; testler doğrudan çağırır.
//
// Her mesaj için sıra:
//   1. Artık gerek yoksa (gönderim durdu, anket dolduruldu) kuyruktan silinir.
//   2. Kişi pasif / SMS izni yok / kara listede / telefonu yok → başarısız (tekrar denenmez).
//   3. Link özeti yazılır, metin üretilir, sürücüye verilir.
//   4. Geçici hata → artan aralıkla tekrar (en çok 3 deneme); kalıcı hata → başarısız.
import { Inject, Injectable, Logger } from '@nestjs/common';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import {
  EN_COK_DENEME,
  VARSAYILAN_METIN,
  bekleme,
  smsMetni,
} from '../lib/sms-text.js';
import {
  SMS_DRIVER,
  SmsSendError,
  type KuyrukTuru,
  type SmsDriver,
} from '../messaging.types.js';
import {
  MessageQueueRepository,
  type KuyrukMesaji,
} from '../repositories/message-queue.repository.js';
import { InviteTokenService } from './invite-token.service.js';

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

    // 2. Gönderilebilir mi?
    const engel = this.engel(m);
    if (engel) {
      await this.repo.markFailed(m, engel);
      return 'failed';
    }
    const telefon = this.telefon(m);
    if (!telefon) {
      await this.repo.markFailed(m, 'no_phone');
      return 'failed';
    }

    // 3. Link ve metin.
    const { token, hash } = this.tokens.token(m.invitation_id, m.token_ver);
    await this.repo.setTokenHash(m.invitation_id, m.token_ver, hash);
    const metin = smsMetni(m.body ?? VARSAYILAN_METIN[m.kind], {
      ad: m.first_name,
      anketAdi: m.survey_title,
      sonTarih: m.closes_at,
      link: this.tokens.link(token),
    });

    // 4. Gönder.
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
