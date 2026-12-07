// Gönderim sihirbazının iş kuralları (Faz 3 / Adım 3.5). Sözleşme: dispatchWizard.ts
// (meta, create, saveDraft, getDraft, sendTest). Referans: mock/handlers/wizard.ts.
//
// POST /waves hata sırası (sahte API ile aynı):
//   404 SURVEY_NOT_FOUND → 409 SURVEY_NOT_PUBLISHED → 403 isimli yetkisi → 422 VALIDATION
//   (kanal, başlangıç, bitiş, hatırlatma, metin) → 422 AUDIENCE_BELOW_THRESHOLD → 422 AUDIENCE_EMPTY
// Gönderim "planlı" yazılır; hemen başlıyorsa zamanlayıcının başlatma adımı aynı istekte çalışır
// (anket aktif olur, davet SMS'leri kuyruğa girer). Kitle önizlemeyle aynı hesaptan çıkar.
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import {
  IdempotencyService,
  requestHash,
} from '../../../common/http/idempotency.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { siraSec } from '../../messaging/lib/channel-choice.js';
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
import { WhatsappSwitchService } from '../../messaging/services/whatsapp-switch.service.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import { SchedulerService } from '../../scheduler/services/scheduler.service.js';
import { durumAdi } from '../../surveys/lib/survey-doc.js';
import type {
  DraftBodyDto,
  TestEmailDto,
  TestSmsDto,
  WaveBodyDto,
} from '../dto/wave.dto.js';
import { ulasilamaz } from '../lib/audience.js';
import {
  etkinEsik,
  hatirlatmaDenetle,
  metinDenetle,
  soruSayisi,
  zamanDenetle,
} from '../lib/wave-rules.js';
import {
  WavesRepository,
  type AnketSatiri,
} from '../repositories/waves.repository.js';
import { AudienceService } from './audience.service.js';
import {
  donemAdi,
  sonrakiDonem,
  takvimHatasi,
  type Siklik,
} from '../lib/recurrence-rules.js';
import { RecurrencesRepository } from '../repositories/recurrences.repository.js';

/** Gönderimi açan kimlik: oturum ya da (tekrarlamada) tanımlayan yönetici. */
export interface Kimlik {
  userId: string;
  tenantId: string;
  isSuperAdmin: boolean;
}

/** hazirla() sonucu: yazılmaya hazır gönderim. */
export interface HazirGonderim {
  anket: AnketSatiri;
  esik: number;
  ulasilan: string[];
  toplam: number;
  hatirlatma: {
    everyDays: number;
    maxCount: number;
    templateId: string;
  } | null;
  sablon: string | null;
  sms: boolean;
  /** kanal başına davet şablonu (6. adım); kanal seçilmediyse null */
  waSablon: string | null;
  epostaSablon: string | null;
  /** bu gönderimde şablon yerine kullanılacak e-posta metni (yalnız e-posta kanalıyla) */
  epostaMetni: { subject: string; body: string } | null;
}

const istanbul = (d: Date, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    ...o,
  }).format(d);
/** YYYY-MM-DD (İstanbul) */
const istanbulGunu = (d: Date) =>
  istanbul(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
/** HH:MM (İstanbul) */
const istanbulSaati = (d: Date) =>
  istanbul(d, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Bir saatte en çok test SMS'i (kötüye kullanım ve kredi israfına karşı). */
const TEST_SAATLIK_SINIR = 5;

const hatalar = {
  surveyNotFound: () => new ApiError(HttpStatus.NOT_FOUND, 'SURVEY_NOT_FOUND'),
  notPublished: () => new ApiError(HttpStatus.CONFLICT, 'SURVEY_NOT_PUBLISHED'),
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
  belowThreshold: (min: number) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'AUDIENCE_BELOW_THRESHOLD', {
      min: String(min),
    }),
  empty: () => new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'AUDIENCE_EMPTY'),
  waveNotFound: () => new ApiError(HttpStatus.NOT_FOUND, 'WAVE_NOT_FOUND'),
  keyRequired: () =>
    new ApiError(HttpStatus.BAD_REQUEST, 'IDEMPOTENCY_KEY_REQUIRED'),
  rateLimited: () =>
    new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', {
      minutes: '60',
    }),
  smsFailed: (reason: string) =>
    new ApiError(HttpStatus.BAD_GATEWAY, 'SMS_FAILED', { reason }),
};

const ayar = (a: AnketSatiri) => a.doc?.settings ?? {};

@Injectable()
export class WizardService {
  constructor(
    private readonly repo: WavesRepository,
    private readonly audience: AudienceService,
    private readonly perms: PermissionsService,
    private readonly idem: IdempotencyService,
    private readonly audit: AuditService,
    private readonly scheduler: SchedulerService,
    private readonly tokens: InviteTokenService,
    private readonly crypto: PeopleCryptoService,
    @Inject(SMS_DRIVER) private readonly driver: SmsDriver,
    private readonly waAnahtar: WhatsappSwitchService,
    private readonly tekrarlar: RecurrencesRepository,
    private readonly posta: MailService,
  ) {}

  private async yetki(user: Kimlik) {
    const y = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const var_ = (kod: string) =>
      user.isSuperAdmin || y.permissions.includes(kod);
    return {
      scope: y.scope,
      canNamed: var_('dispatch.named'),
      canSms: var_('channel.sms'),
      canWa: var_('channel.whatsapp'),
      canEmail: var_('channel.email'),
    };
  }

  /* ---------- GET /waves/wizard ---------- */

  async meta(user: SessionUser) {
    const [
      anketler,
      sablonlar,
      telefon,
      taban,
      y,
      waAcik,
      waSablonlar,
      epSablonlar,
      epostaHazir,
    ] = await Promise.all([
      this.repo.ownSurveys(user.tenantId, user.userId),
      this.repo.templates(user.tenantId, user.userId),
      this.repo.userPhone(user.userId),
      this.repo.thresholdFloor(user.tenantId),
      this.yetki(user),
      this.waAnahtar.kullanilabilir(user.tenantId),
      this.repo.channelTemplates(user.tenantId, user.userId, 'whatsapp'),
      this.repo.channelTemplates(user.tenantId, user.userId, 'email'),
      this.posta.hazirMi(user.tenantId),
    ]);
    return {
      surveys: anketler.map((a) => ({
        id: a.id,
        title: a.title,
        status: durumAdi(a.state),
        version: a.version_no,
        questionCount: soruSayisi(a.doc),
        privacy: ayar(a).privacy === 'named' ? 'named' : 'anonymous',
        threshold: etkinEsik(ayar(a).threshold, taban),
        defaultDays:
          typeof ayar(a).defaultDays === 'number' ? ayar(a).defaultDays : 14,
        singleDevice: ayar(a).singleDevice !== false,
        takeover: ayar(a).takeover === 'none' ? 'none' : 'sms',
      })),
      templates: sablonlar.map((t) => ({
        id: t.id,
        name: t.name,
        kind: t.kind,
        text: t.body,
      })),
      // Kanal başına davet şablonları (6. adım): WhatsApp'ta yalnız onaylı, e-postada konulu
      waTemplates: waSablonlar.map((t) => ({
        id: t.id,
        name: t.name,
        isDefault: t.is_default,
        subject: t.subject,
        body: t.body,
      })),
      emailTemplates: epSablonlar.map((t) => ({
        id: t.id,
        name: t.name,
        subject: t.subject,
        isDefault: t.is_default,
        body: t.body,
      })),
      // Geliştirmede sahte sürücü de "bağlı" sayılır (yoksa sihirbaz SMS kanalını kapatır).
      features: {
        // Ayarlar → WhatsApp açık + (üretimde) Meta hesabı kayıtlı; kanal için ayrıca channel.whatsapp izni
        whatsapp: waAcik,
        // Kurumun SMTP hesabı (ya da .env yedeği) hazır mı; kanal için ayrıca channel.email izni
        email: epostaHazir,
        smsProvider:
          this.driver.name !== 'fake' || process.env.NODE_ENV !== 'production',
      },
      canNamed: y.canNamed,
      myPhoneLast4: telefon.phone_last4,
    };
  }

  /* ---------- POST /waves ---------- */

  async create(
    user: SessionUser,
    b: WaveBodyDto,
    key: string | null,
    ip: string | null,
  ) {
    // Anahtar zorunlu: anahtarsız ikinci istek ikinci gönderimi (ikinci SMS dalgasını) açardı
    if (!key) throw hatalar.keyRequired();
    return this.idem.run(user.tenantId, key, requestHash(b), () =>
      this.olustur(user, b, ip),
    );
  }

  /**
   * Gönderimi doğrular ve hazırlar; KAYIT YAZMAZ. Sihirbaz (POST /waves) ve tekrarlamanın her
   * dönemi (6.6) aynı kuralla: anket yayında mı, izinler, kanallar, hatırlatma, metin, kitle, eşik.
   * `araDenetim`: sihirbazın tarih kuralı — sahte API'deki hata sırası korunsun diye kanaldan sonra.
   */
  async hazirla(
    user: Kimlik,
    b: WaveBodyDto,
    araDenetim?: () => void,
  ): Promise<HazirGonderim> {
    const [anket] = await this.repo.ownSurveys(
      user.tenantId,
      user.userId,
      b.surveyId,
    );
    if (!anket) throw hatalar.surveyNotFound();
    if (
      !['scheduled', 'live'].includes(anket.state) ||
      !anket.published_version_id
    )
      throw hatalar.notPublished();
    const y = await this.yetki(user);
    if (b.privacy === 'named' && !y.canNamed) throw hatalar.forbidden();

    // Biçim kuralları (sahte API sırası). Kanal: SMS, WhatsApp, e-posta; sıra = öncelik (5.9, 27 Kasım).
    const sms = b.channels.includes('sms');
    const wa = b.channels.includes('whatsapp');
    const em = b.channels.includes('email');
    if (!sms && !wa && !em) throw hatalar.validation({ channels: 'required' });
    if (wa && !(await this.waAnahtar.kullanilabilir(user.tenantId)))
      throw hatalar.validation({ channels: 'whatsapp_disabled' });
    if (em && !(await this.posta.hazirMi(user.tenantId)))
      throw hatalar.validation({ channels: 'email_disabled' });
    if ((sms && !y.canSms) || (wa && !y.canWa) || (em && !y.canEmail))
      throw hatalar.forbidden();
    // Kanal şablonları: seçildiyse kullanıcının görebildiği, etkin davet şablonu (WhatsApp'ta onaylı)
    const waSablon = wa && b.waTemplateId ? b.waTemplateId : null;
    const epostaSablon = em && b.emailTemplateId ? b.emailTemplateId : null;
    if (
      waSablon &&
      !(await this.repo.channelTemplateOk(
        user.tenantId,
        user.userId,
        'whatsapp',
        waSablon,
      ))
    )
      throw hatalar.validation({ waTemplateId: 'template' });
    if (
      epostaSablon &&
      !(await this.repo.channelTemplateOk(
        user.tenantId,
        user.userId,
        'email',
        epostaSablon,
      ))
    )
      throw hatalar.validation({ emailTemplateId: 'template' });
    // E-posta metni gönderim bazında: yalnız e-posta kanalıyla, konu + gövde birlikte
    const epostaMetniHata = em
      ? epostaMetniHatasi(b.emailSubject, b.emailBody)
      : null;
    if (epostaMetniHata) throw hatalar.validation(epostaMetniHata);
    araDenetim?.();
    const hatirlatma = b.privacy === 'named' ? (b.reminder ?? null) : null;
    const hHata = hatirlatmaDenetle(hatirlatma);
    if (hHata) throw hatalar.validation({ reminder: hHata });
    let sablon: string | null = null;
    if (hatirlatma?.templateId) {
      if (
        !(await this.repo.reminderTemplateOk(
          user.tenantId,
          user.userId,
          hatirlatma.templateId,
        ))
      ) {
        throw hatalar.validation({ reminder: 'template' });
      }
      sablon = hatirlatma.templateId;
    }
    // SMS metni yalnız SMS kanalı varsa (WhatsApp onaylı şablonla gider)
    const mHata = sms ? metinDenetle(b.smsText) : null;
    if (mHata) throw hatalar.validation({ smsText: mHata });

    // Kitle: önizlemeyle aynı hesap. Ulaşılamayanlara davet açılmaz (skipped).
    const { sonuc, kisiler } = await this.audience.resolve(
      user.tenantId,
      y.scope,
      b.audience,
    );
    const esik = etkinEsik(
      ayar(anket).threshold,
      await this.repo.thresholdFloor(user.tenantId),
    );
    if (b.privacy === 'anonymous' && sonuc.ids.length < esik)
      throw hatalar.belowThreshold(esik);
    const ulasilan = kisiler
      .filter((k) => ulasilamaz(k, b.channels) === null)
      .map((k) => k.id);
    if (!ulasilan.length) throw hatalar.empty();
    return {
      anket,
      esik,
      ulasilan,
      toplam: sonuc.ids.length,
      hatirlatma,
      sablon,
      sms,
      waSablon,
      epostaSablon,
      epostaMetni: em ? epostaMetni(b.emailSubject, b.emailBody) : null,
    };
  }

  /** Hazırlanmış gönderimi yazar (planlı; başlatmayı zamanlayıcının startDue'su yapar). */
  private gonderimYaz(
    trx: Parameters<WavesRepository['insertWave']>[0],
    user: Kimlik,
    b: WaveBodyDto,
    h: HazirGonderim,
    v: {
      ad: string;
      opens: Date;
      closes: Date;
      recurrence?: { id: string; periodNo: number };
    },
  ): Promise<string> {
    return this.repo.insertWave(trx, {
      tenantId: user.tenantId,
      userId: user.userId,
      surveyId: h.anket.id,
      versionId: h.anket.published_version_id!,
      name: v.ad,
      privacy: b.privacy,
      minGroup: h.esik,
      audience: b.audience,
      opens: v.opens,
      closes: v.closes,
      smsText: h.sms ? b.smsText!.trim() : null,
      // Kanallar verilen sırayla denenir (panel sırayı gönderir); mod yoksa sırayla
      channelOrder: siraSec(b.channels),
      sendMode: b.sendMode ?? 'sequential',
      singleDevice: b.singleDevice,
      takeover: b.takeover === 'sms' ? 'otp' : 'none',
      reminder: h.hatirlatma ? { ...h.hatirlatma, templateId: h.sablon } : null,
      personIds: h.ulasilan,
      recurrence: v.recurrence,
      // Tekrarlamanın dönemleri sihirbazdan açılmaz: durum saklanmaz
      wizardState: v.recurrence ? null : (b.wizardState ?? null),
      waTemplateId: h.waSablon,
      emailTemplateId: h.epostaSablon,
      emailSubject: h.epostaMetni?.subject ?? null,
      emailBody: h.epostaMetni?.body ?? null,
    });
  }

  private async olustur(user: SessionUser, b: WaveBodyDto, ip: string | null) {
    let zaman!: { opens: Date; closes: Date };
    const h = await this.hazirla(user, b, () => {
      const z = zamanDenetle(
        { startAt: b.startAt ?? null, endAt: b.endAt },
        new Date(),
      );
      if ('hata' in z) throw hatalar.validation(z.hata);
      zaman = z;
    });
    if (b.recurrence) return this.tekrarlamaAc(user, b, h, zaman, ip);
    if (b.wizardState && JSON.stringify(b.wizardState).length > 200_000)
      throw hatalar.validation({ wizardState: 'tooLarge' });

    const ad = b.name.trim() || h.anket.title;
    const hemen = !b.startAt;
    const id = await this.repo.transaction(async (trx) => {
      const dalga = await this.gonderimYaz(trx, user, b, h, { ad, ...zaman });
      if (b.draftId)
        await this.repo.deleteDraft(trx, user.tenantId, user.userId, b.draftId);
      // Yalnız gönderim düzeyinde kayıt: anonimde kişi bazlı olay yazılmaz.
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: hemen ? 'wave.start' : 'wave.schedule',
        subjectType: 'wave',
        subjectId: dalga,
        meta: {
          name: ad,
          survey: h.anket.title,
          recipients: h.ulasilan.length,
          privacy: b.privacy,
        },
        ip,
      });
      return dalga;
    });
    if (hemen) await this.scheduler.startNow(user.tenantId);
    return {
      id,
      created: h.ulasilan.length,
      skipped: h.toplam - h.ulasilan.length,
    };
  }

  /**
   * "Tekrarla" (6.6, G8): gönderim yerine tekrarlama kaydı. Takvim sihirbazın başlangıç / bitişinden:
   * ilk dönem günü + saati, açık kalma süresi. İlk dönem "şimdi" ise aynı işlemde açılır (bugünkü
   * "hemen başlat" gibi); değilse zamanlayıcı vaktinde açar.
   */
  private async tekrarlamaAc(
    user: SessionUser,
    b: WaveBodyDto,
    h: HazirGonderim,
    zaman: { opens: Date; closes: Date },
    ip: string | null,
  ) {
    const r = b.recurrence!;
    const openDays = Math.max(
      1,
      Math.ceil((zaman.closes.getTime() - zaman.opens.getTime()) / 86_400_000),
    );
    const takvim = {
      cadence: r.cadence as Siklik,
      everyWeeks: r.cadence === 'weeks' ? (r.everyWeeks ?? null) : null,
      startOn: istanbulGunu(zaman.opens),
      sendTime: istanbulSaati(zaman.opens),
    };
    const bitis = { endsOn: r.endsOn || null, maxRuns: r.maxRuns ?? null };
    const f = takvimHatasi({ ...takvim, openDays, ...bitis });
    if (Object.keys(f).length) throw hatalar.validation(f);

    const ad = b.name.trim() || h.anket.title;
    const hemen = !b.startAt;
    // Şablon: zaman ve taslak alanları hariç sihirbaz gövdesi (her dönemde yeniden doğrulanır)
    const {
      startAt: _s,
      endAt: _e,
      draftId: _d,
      recurrence: _r,
      ...sablon
    } = b;
    const sonuc = await this.repo.transaction(async (trx) => {
      const tekrar = await this.tekrarlar.insert(trx, {
        tenantId: user.tenantId,
        surveyId: h.anket.id,
        userId: user.userId,
        name: ad,
        ...takvim,
        openDays,
        ...bitis,
        template: { ...sablon, name: ad },
        runsDone: hemen ? 1 : 0,
        // hemen: ilk dönem şimdi açılır, sıradaki 2. dönem; değilse ilk dönem başlangıçta
        nextRunAt: hemen
          ? (sonrakiDonem(takvim, 1, bitis)?.at ?? null)
          : zaman.opens,
      });
      let dalga: string | null = null;
      if (hemen) {
        dalga = await this.gonderimYaz(trx, user, b, h, {
          ad: donemAdi(ad, 1),
          ...zaman,
          recurrence: { id: tekrar, periodNo: 1 },
        });
      }
      if (b.draftId)
        await this.repo.deleteDraft(trx, user.tenantId, user.userId, b.draftId);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'recurrence.create',
        subjectType: 'recurrence',
        subjectId: tekrar,
        meta: {
          name: ad,
          survey: h.anket.title,
          cadence: takvim.cadence,
          privacy: b.privacy,
        },
        ip,
      });
      return { tekrar, dalga };
    });
    if (hemen) await this.scheduler.startNow(user.tenantId);
    return {
      id: sonuc.dalga,
      recurrenceId: sonuc.tekrar,
      created: hemen ? h.ulasilan.length : 0,
      skipped: hemen ? h.toplam - h.ulasilan.length : 0,
    };
  }

  /**
   * Tekrarlamanın bir dönemini açar (zamanlayıcı, 6.6): sihirbazla AYNI kurallar, tanımlayanın o
   * anki izin ve kapsamıyla. Kural ihlali ApiError olarak döner; çağıran duraklatır ya da atlar.
   */
  async donemAc(
    user: Kimlik,
    b: WaveBodyDto,
    v: {
      ad: string;
      opens: Date;
      closes: Date;
      recurrence: { id: string; periodNo: number };
    },
  ): Promise<{ id: string; created: number }> {
    const h = await this.hazirla(user, b);
    const id = await this.repo.transaction(async (trx) => {
      const dalga = await this.gonderimYaz(trx, user, b, h, v);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'wave.schedule',
        subjectType: 'wave',
        subjectId: dalga,
        meta: {
          name: v.ad,
          survey: h.anket.title,
          recipients: h.ulasilan.length,
          privacy: b.privacy,
          recurrence: v.recurrence.id,
          period: v.recurrence.periodNo,
        },
        ip: null,
      });
      return dalga;
    });
    return { id, created: h.ulasilan.length };
  }

  /* ---------- taslak ---------- */

  async saveDraft(
    user: SessionUser,
    b: DraftBodyDto,
  ): Promise<{ id: string; created: boolean }> {
    const surveyId =
      typeof b.state.surveyId === 'string' ? b.state.surveyId : null;
    const [anket] = surveyId
      ? await this.repo.ownSurveys(user.tenantId, user.userId, surveyId)
      : [];
    if (!anket) throw hatalar.validation({ surveyId: 'required' });
    if (JSON.stringify(b.state).length > 200_000)
      throw hatalar.validation({ state: 'tooLarge' });
    const ad =
      (typeof b.state.name === 'string' && b.state.name.trim()) || anket.title;
    if (
      b.id &&
      (await this.repo.updateDraft(user.tenantId, user.userId, b.id, {
        surveyId: anket.id,
        name: ad,
        state: b.state,
      }))
    ) {
      return { id: b.id, created: false };
    }
    const privacy = ayar(anket).privacy === 'named' ? 'named' : 'anonymous';
    const id = await this.repo.insertDraft(user.tenantId, user.userId, {
      surveyId: anket.id,
      name: ad,
      privacy,
      state: b.state,
    });
    return { id, created: true };
  }

  async getDraft(
    user: SessionUser,
    id: string,
  ): Promise<{ id: string; state: unknown }> {
    const d = await this.repo.getDraft(user.tenantId, user.userId, id);
    if (!d) throw hatalar.waveNotFound();
    return d;
  }

  /* ---------- test SMS'i ---------- */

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
