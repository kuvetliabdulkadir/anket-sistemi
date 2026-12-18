// Kuyruk işleyicisi: sırası gelen davet ve hatırlatma mesajlarını (SMS / WhatsApp / e-posta) gönderir.
// Zamanlayıcı (Adım 3.3) bunu dakikada bir çağırır; testler doğrudan çağırır.
//
// Her mesaj için sıra:
//   1. Artık gerek yoksa (gönderim durdu, anket dolduruldu) kuyruktan silinir.
//   2. Mesajın kanalı o anki duruma göre uygun mu (lib/channel-choice.ts engelSebebi): değilse
//      sequential modda aynı satır sıradaki uygun kanala çevrilir; yoksa / all modda başarısız.
//   3. Link özeti yazılır, metin üretilir, sürücüye verilir.
//   4. SMS’te sıradaki uygun kanal öncelikli. Diğer geçici hatalar → artan aralıkla tekrar (en çok 3 deneme); kalıcı hata → başarısız.
//      WhatsApp'ta yok → numara 14 gün WhatsApp'a kapanır. Sequential modda kalıcı teslim hatası
//      (gecisGerekir) sıradaki uygun kanala yeni mesaj olarak geçer (retry_of).
import { Inject, Injectable, Logger } from '@nestjs/common';
import { MailSendError } from '../../mail/mail.types.js';
import { MailService } from '../../mail/services/mail.service.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import { epostaSablonu, smsSablonu } from '../lib/builtin-messages.js';
import { davetPostasi } from '../lib/invite-mail.js';
import { ekDegiskenler } from '../lib/message-vars.js';
import { UnsubscribeService } from './unsubscribe.service.js';
import {
  EN_COK_DENEME,
  bekleme,
  smsMetni,
} from '../lib/sms-text.js';
import {
  WA_ENGEL_GUN,
  engelSebebi,
  atlananEposta,
  gecisGerekir,
  siradakiKanal,
  waDegiskenleri,
  type Kanal,
  type KanalDurumu,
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

/** Kuyruk satırından kanal durumu. epostaAcik: kurumun posta hesabı hazır mı (MailService.hazirMi). */
function durumu(m: KuyrukMesaji, epostaAcik: boolean): KanalDurumu {
  return {
    kisiAktif: m.person_active,
    telefonVar: m.phone_bidx !== null,
    epostaVar: m.email_bidx !== null,
    smsOk: m.sms_ok,
    waOk: m.wa_ok,
    epostaOk: m.email_ok,
    smsEngel: m.suppression,
    // Üretimde Meta hesabı şart: yoksa mesaj sahte sürücüde "gönderildi" sayılıp kaybolurdu
    waAcik: m.wa_enabled && (m.wa_account || !uretim()),
    waSablonHazir: m.wa_template_name !== null,
    waEngel: m.wa_suppression,
    epostaAcik,
    epostaEngel: m.email_suppression,
  };
}

/** Kanalın alıcı indeksi (to_bidx): telefonlu kanallar telefon, e-posta adres. */
const adres = (m: KuyrukMesaji, k: Kanal) =>
  k === 'email' ? m.email_bidx : m.phone_bidx;

@Injectable()
export class MessageWorkerService {
  private readonly log = new Logger('MesajKuyrugu');

  constructor(
    private readonly repo: MessageQueueRepository,
    private readonly tokens: InviteTokenService,
    private readonly crypto: PeopleCryptoService,
    @Inject(SMS_DRIVER) private readonly driver: SmsDriver,
    @Inject(WHATSAPP_DRIVER) private readonly wa: WhatsappDriver,
    private readonly posta: MailService,
    private readonly abonelik: UnsubscribeService,
  ) {}

  /**
   * Webhook: gönderilmiş WhatsApp mesajı sonradan "gitmedi" bildirildi (durum zaten 'failed' yazıldı).
   * Numara WhatsApp'ta yoksa geçici engel; "Sırayla" modunda aynı davet sıradaki kanaldan gider
   * (queueFallback idem_key tekil: aynı bildirim iki kez gelse de ikinci mesaj oluşmaz).
   */
  async sonradanBasarisiz(mesajId: string, sebep: string): Promise<void> {
    const m = await this.repo.tekMesaj(mesajId);
    if (!m) return;
    if (sebep === 'not_on_whatsapp') await this.repo.suppressWhatsapp(m, WA_ENGEL_GUN);
    await this.sonrakineGec(m, sebep);
  }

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

    // WhatsApp izni turun başındaki bilgi değil, şimdiki: arada "DUR" gelmiş olabilir
    if (m.channel_order.includes('whatsapp') && m.wa_ok)
      m = { ...m, wa_ok: await this.repo.waIzni(m.person_id) };

    // 2. Kanal şimdi uygun mu? Değilse (sequential) aynı satır sıradaki uygun kanala çevrilir.
    const d = durumu(m, await this.posta.hazirMi(m.tenant_id));
    const engel = engelSebebi(m.channel, d);
    if (engel) {
      const sonraki =
        m.send_mode === 'sequential'
          ? siradakiKanal(m.channel_order, m.channel, d)
          : null;
      const yeniAdres = sonraki ? adres(m, sonraki) : null;
      if (!sonraki || !yeniAdres) {
        const neden = m.channel === 'email' && engel === 'invalid_email' && d.epostaEngel
          ? 'email_suppressed' : engel;
        await this.repo.markFailed(m, neden, {
          emailSkipped: m.send_mode === 'sequential' ? atlananEposta(m.channel_order, m.channel, d) : null,
        });
        return 'failed';
      }
      await this.repo.switchChannel(m.id, sonraki, yeniAdres);
      m = { ...m, channel: sonraki, to_bidx: yeniAdres };
    }
    const kanal = m.channel;
    // Adres: telefonlu kanallarda şifreli numara, e-postada şifreli adres açılır
    const alici =
      kanal === 'email'
        ? this.crypto.decryptEmail(m.email_enc)
        : this.telefon(m);
    if (!alici) {
      await this.repo.markFailed(
        m,
        kanal === 'email' ? 'no_email' : 'no_phone',
      );
      return 'failed';
    }

    // 3. Link (all modda kanallar aynı davetin aynı linkini taşır).
    const { token, hash } = this.tokens.token(m.invitation_id, m.token_ver);
    await this.repo.setTokenHash(m.invitation_id, m.token_ver, hash);
    const link = this.tokens.link(token);

    // 4. Gönder.
    if (kanal === 'email') return this.postaGonder(m, alici, link);
    return kanal === 'sms'
      ? this.smsGonder(m, alici, link, d)
      : this.waGonder(m, alici, link);
  }

  /** Anket daveti / hatırlatma e-postası (kurumun SMTP hesabıyla). */
  private async postaGonder(
    m: KuyrukMesaji,
    eposta: string,
    link: string,
  ): Promise<keyof KuyrukTuru> {
    const p = davetPostasi({
      tur: m.kind,
      ad: m.first_name,
      anketAdi: m.survey_title,
      kurum: m.company_name ?? '',
      link,
      sonTarih: m.closes_at,
      ek: ekDegiskenler(m),
      abonelik: this.abonelik.link(m.person_id),
      sablon: epostaSablonu(m.email_subject, m.email_body, m.kind, m.builtin),
    });
    try {
      const r = await this.posta.send({
        to: eposta,
        ...p,
        tenantId: m.tenant_id,
        listUnsubscribe: this.abonelik.link(m.person_id),
      });
      await this.repo.markSent(m.id, m.invitation_id, r.messageId, null, null);
      return 'sent';
    } catch (e) {
      // Adres geçersiz / sunucu reddi kalıcı; bağlantı ve kimlik hatası geçici (hesap düzelince gider)
      const kod = e instanceof MailSendError ? e.code : 'CONNECTION_FAILED';
      if (!(e instanceof MailSendError))
        this.log.warn(`Mesaj ${m.id}: ${(e as Error).message}`);
      const gecici = kod === 'CONNECTION_FAILED' || kod === 'AUTH_FAILED';
      if (gecici && m.attempts < EN_COK_DENEME) {
        await this.repo.postpone(m.id, bekleme(m.attempts), kod);
        return 'retried';
      }
      const sebep =
        kod === 'INVALID_ADDRESS' ? 'invalid_email'
          : kod === 'AUTH_FAILED' ? 'smtp_auth_failed'
          : kod === 'CONNECTION_FAILED' ? 'smtp_connection_failed'
          : 'smtp_rejected';
      await this.repo.markFailed(m, sebep);
      await this.sonrakineGec(m, sebep);
      return 'failed';
    }
  }

  private async smsGonder(
    m: KuyrukMesaji,
    telefon: string,
    link: string,
    durum: KanalDurumu,
  ): Promise<keyof KuyrukTuru> {
    const metin = smsMetni(smsSablonu(m.body, m.kind, m.builtin), {
      ad: m.first_name,
      anketAdi: m.survey_title,
      sonTarih: m.closes_at,
      link,
      ...ekDegiskenler(m),
    });
    let sonuc;
    try {
      sonuc = await this.driver.send({
        to: telefon,
        text: metin,
        ref: m.idem_key,
        tenantId: m.tenant_id,
      });
    } catch (e) {
      // Beklenmeyen hata (ağ kopması vb.) geçici sayılır.
      const hata =
        e instanceof SmsSendError ? e : new SmsSendError('temporary', true);
      if (!(e instanceof SmsSendError))
        this.log.warn(`Mesaj ${m.id}: ${(e as Error).message}`);
      // Aynı daveti iki kanalda birden kuyruğa almadan, ilk uygun yedeğe geç.
      const sonraki = m.send_mode === 'sequential'
        ? siradakiKanal(m.channel_order, 'sms', durum, hata.reason)
        : null;
      const hedef = sonraki && adres(m, sonraki);
      const sebep = hata.code === 'AUTH_FAILED' ? 'sms_auth_failed'
        : hata.code === 'NO_BALANCE' ? 'sms_no_balance' : hata.reason;
      if (sonraki && hedef) {
        await this.repo.markFailed(m, sebep, { yedek: { kanal: sonraki, hedef } });
        return 'failed';
      }
      if (hata.retryable && sebep === 'temporary' && m.attempts < EN_COK_DENEME) {
        await this.repo.postpone(m.id, bekleme(m.attempts), sebep);
        return 'retried';
      }
      await this.repo.markFailed(m, sebep, {
        emailSkipped: m.send_mode === 'sequential' ? atlananEposta(m.channel_order, 'sms', durum) : null,
      });
      return 'failed';
    }
    // Kayıt hatası, sağlayıcının SMS'i reddettiği anlamına gelmez.
    await this.repo.markSent(
      m.id,
      m.invitation_id,
      sonuc.providerMsgId,
      sonuc.segments,
      sonuc.accountId ?? null,
    );
    return 'sent';
  }

  /** Sequential modda kalıcı teslim hatası: aynı davet sıradaki uygun kanaldan yeni mesajla denenir. */
  private async sonrakineGec(m: KuyrukMesaji, sebep: string): Promise<void> {
    if (m.send_mode !== 'sequential' || !gecisGerekir(m.channel, sebep)) return;
    // Bu turda öğrenilen engel de hesaba katılır (numara WhatsApp'ta yok → WhatsApp atlanır)
    const d = {
      ...durumu(m, await this.posta.hazirMi(m.tenant_id)),
      ...(sebep === 'invalid_email' ? { epostaEngel: sebep } : {}),
      ...(sebep === 'not_on_whatsapp' ? { waEngel: sebep } : {}),
      ...(sebep === 'invalid_number' ? { smsEngel: sebep } : {}),
    };
    const sonraki = siradakiKanal(m.channel_order, m.channel, d, sebep);
    const yeniAdres = sonraki ? adres(m, sonraki) : null;
    if (sonraki && yeniAdres)
      await this.repo.queueFallback(m, sonraki, yeniAdres);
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
      // 131050 (wa_blocked): kişi pazarlama mesajlarını durdurdu. Genel engel değil, izin kapanmaz;
      // bu mesaj başarısız sayılır, sıradaki kanala geçilir. İzni yalnız kişinin "DUR" yazması kapatır.
      await this.repo.markFailed(m, sebep);
      await this.sonrakineGec(m, sebep);
      return 'failed';
    }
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
