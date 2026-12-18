// Genel Bakış (Faz 4 / 4.10, K13). Her kart ayrı uç; sahte API'deki uydurmalar (sentetik otomasyon
// serisi, sabit 84/58, SMS bakiyesi 1250) gerçeğe taşınmadı:
//   - SMS bakiyesi sağlayıcıdan, 5 dk önbellekle (Faz 5 / 5.4); bakiye vermeyen sürücüde null ("bilinmiyor")
//   - takip bekleyen müşteri: kendi kurallarındaki "yeni" takip satırları (4.11)
// Kapsam raporlarla aynı (K8): rapor görme izni yoksa yalnız kendi anketleri.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ortamSmtp } from '../../mail/services/mail-drivers.js';
import type { Kanal } from '../../messaging/repositories/channel-account.repository.js';
import { ChannelAccountService } from '../../messaging/services/channel-account.service.js';
import { SmsDriverBuilder } from '../../messaging/services/sms-driver.builder.js';
import { WhatsappSwitchService } from '../../messaging/services/whatsapp-switch.service.js';
import { SchedulerService } from '../../scheduler/services/scheduler.service.js';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { Scope } from '../../auth/lib/scope.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { SmsBalanceService } from '../../messaging/services/sms-balance.service.js';
import { raporEsigi } from '../../reports/lib/privacy-rules.js';
import { olcekPuani } from '../../reports/lib/report-summary.js';
import { listeOgesi } from '../../reports/lib/report-view.js';
import { HEPSI, type CevapSiniri } from '../../reports/lib/report-sources.js';
import { ReportListRepository } from '../../reports/repositories/report-list.repository.js';
import { ReportContextService } from '../../reports/services/report-context.service.js';
import type {
  DashboardPeriodDto,
  DashboardTrendDto,
} from '../dto/dashboard-query.dto.js';
import {
  donem,
  egilim,
  oncekiDonem,
  oran,
  toplam,
  type Birim,
} from '../lib/period.js';
import {
  DashboardRepository,
  type Bakan,
} from '../repositories/dashboard.repository.js';

const GUN = 86_400_000;
const BOS_KAPSAM: Scope = {
  unlimited: false,
  allUnits: false,
  types: null,
  subtreePaths: [],
  exactPaths: [],
};
const RAPORLU = ['live', 'closed', 'archived'];

const kpi = (value: number, previous: number | null) => ({ value, previous });

@Injectable()
export class DashboardService {
  constructor(
    private readonly perms: PermissionsService,
    private readonly repo: DashboardRepository,
    private readonly raporlar: ReportListRepository,
    private readonly bakiye: SmsBalanceService,
    private readonly hesaplar: ChannelAccountService,
    private readonly whatsapp: WhatsappSwitchService,
    private readonly zamanlayici: SchedulerService,
    private readonly cfg: ConfigService,
    private readonly smsKurucu: SmsDriverBuilder,
    private readonly rapor: ReportContextService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Gönderimin puanı panoda gösterilebilir mi: rapor o gönderimi TEK BAŞINA açabiliyorsa (kilitsiz,
   * seçici açık ya da tek kaynak). Yoksa "rapor toplamı − bu gönderim" farkı eşik altındaki öteki
   * gönderimi ele verirdi. Aksiyon puanındaki kuralla aynı (report-breakdown questionScore).
   * Açıksa raporun o gönderim için görünür sayısı ve parti sınırı (O5) döner; pano aynısını kullanır.
   */
  private async tekBasinaAcik(
    user: SessionUser,
    anketId: string,
    waveId: string,
  ): Promise<{
    gorunur: number;
    parti: number | null;
    cevap: CevapSiniri | null;
  } | null> {
    try {
      const b = await this.rapor.baglam(user, anketId, waveId);
      if (b.locked) return null;
      const acik =
        b.waveId === waveId ||
        (b.secili.length === 1 &&
          b.secili[0]!.dalgalar.length === 1 &&
          b.secili[0]!.dalgalar[0] === waveId);
      if (!acik) return null;
      const i = b.k.sinir?.dalgalar.indexOf(waveId) ?? -1;
      return {
        gorunur: b.secili[0]!.gorunur,
        parti: b.k.sinir ? (b.k.sinir.partiler[i] ?? 0) : null,
        cevap: b.k.cevap ?? null,
      };
    } catch (e) {
      if (e instanceof ApiError) return null;
      throw e;
    }
  }

  private async bakan(user: SessionUser): Promise<Bakan> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    return {
      tenantId: user.tenantId,
      userId: user.userId,
      scope: yetki.permissions.includes('report.view')
        ? yetki.scope
        : BOS_KAPSAM,
    };
  }

  /** Kümedeki başlamış anketler (rapor listesiyle aynı sorgu: kilit hesabı da aynı). */
  private async anketler(b: Bakan, states: string[]) {
    const satirlar = await this.raporlar.list(b.tenantId, b.userId, b.scope, {
      states,
      categoryId: null,
      periodDays: null,
    });
    const simdi = new Date();
    return satirlar.map((r) => ({ satir: r, oge: listeOgesi(r, simdi) }));
  }

  async summary(user: SessionUser, q: DashboardPeriodDto) {
    const b = await this.bakan(user);
    const simdi = Date.now();
    const aralik = donem(q.period, q.from, q.to, simdi);
    const once = oncekiDonem(aralik);
    const [dalgalar, canli, raporlu, kendi, oncekiAktif, aktif] =
      await Promise.all([
        this.repo.dalgalar(b, new Date(once[0]), new Date(aralik[1])),
        this.anketler(b, ['live']),
        this.anketler(b, RAPORLU),
        this.repo.anketiVar(b),
        this.repo.aktifAnda(b, new Date(aralik[0])),
        this.repo.aktifAnketlerim(b),
      ]);
    const simdiki = toplam(dalgalar, aralik);
    const onceki = toplam(dalgalar, once);
    // "Aktif anketlerim" ve "Kilitli" kartları kişinin KENDİ yayındaki anketleri (yanlarındaki
    // liste kartı ve /anketler?durum=aktif ile aynı küme); kapsamdaki başkasının anketi sayılmaz
    const benim = canli.filter((x) => x.satir.sahip);
    return {
      activeSurveys: kpi(aktif, oncekiAktif),
      invitesSent: kpi(simdiki.sent, onceki.sent || null),
      // Toplam olduğu için kilitli anketlerin katılımı da içindedir (sahte API ile aynı)
      avgParticipation: kpi(simdiki.rate, onceki.sent ? onceki.rate : null),
      lockedSurveys: benim.filter((x) => x.oge.locked).length,
      hasAnySurvey: kendi || raporlu.length > 0,
    };
  }

  async trend(user: SessionUser, q: DashboardTrendDto) {
    const b = await this.bakan(user);
    const aralik = donem(q.period, q.from, q.to, Date.now());
    const birim: Birim = q.unit === 'month' ? 'month' : 'week';
    const scope = q.scope ?? 'all';
    let esik: number | null = null;
    let yalniz: { surveyId?: string; automation?: boolean } = {};
    if (scope === 'automations') yalniz = { automation: true };
    else if (scope !== 'all') {
      const x = (await this.anketler(b, RAPORLU)).find(
        (a) => a.oge.surveyId === scope,
      );
      if (!x) throw new ApiError(HttpStatus.NOT_FOUND, 'SURVEY_NOT_FOUND');
      // Kilitli anket tek başına seçilemez: haftalık tamamlanan sayısı eşik altı grubu ele verirdi
      if (x.oge.locked)
        throw new ApiError(HttpStatus.CONFLICT, 'SURVEY_LOCKED');
      esik = x.satir.privacy === 'named' ? null : raporEsigi(x.satir.esikler);
      yalniz = { surveyId: scope };
    }
    const dalgalar = await this.repo.dalgalar(
      b,
      new Date(aralik[0]),
      new Date(aralik[1]),
      yalniz,
    );
    return { points: egilim(dalgalar, aralik, birim), threshold: esik };
  }

  async trendOptions(user: SessionUser) {
    const b = await this.bakan(user);
    return (await this.anketler(b, RAPORLU)).map(({ oge }) => ({
      id: oge.surveyId,
      title: oge.title,
      locked: oge.locked,
    }));
  }

  async upcoming(user: SessionUser) {
    const b = await this.bakan(user);
    const simdi = new Date();
    const satirlar = await this.repo.yaklasan(
      b,
      simdi,
      new Date(simdi.getTime() + 14 * GUN),
    );
    return satirlar.map((x) => ({ ...x, at: new Date(x.at).toISOString() }));
  }

  async recentWaves(user: SessionUser, q: DashboardPeriodDto) {
    const b = await this.bakan(user);
    const aralik = donem(q.period, q.from, q.to, Date.now());
    const dalgalar = await this.repo.dalgalar(
      b,
      new Date(aralik[0]),
      new Date(aralik[1]),
    );
    return dalgalar.slice(0, 5).map((d) => ({
      id: d.id,
      surveyId: d.surveyId,
      surveyTitle: d.surveyTitle,
      sentAt: new Date(d.opensAt).toISOString(),
      recipients: d.sent,
      delivered: d.delivered,
      failed: d.failed,
    }));
  }

  /**
   * Gönderim karşılaştırması (24 Kasım, A4): seçilen dönemde elle yapılmış son 6 gönderim yan yana — katılım oranı
   * ve ortalama puan (1–5, ölçek soruları; raporun "ortalama"sıyla aynı hesap). Anonim gönderimde
   * görünür cevap eşiğin altındaysa puan verilmez (lowSample). Otomatik gönderimler haftalık çizgide.
   */
  async compare(user: SessionUser, q: DashboardPeriodDto) {
    const b = await this.bakan(user);
    // Dönem üstteki seçiciden gelir (28 Kasım: kart önceden dönemi yok sayıyordu)
    const aralik = donem(q.period, q.from, q.to, Date.now());
    const dalgalar = await this.repo.karsilastirma(
      b,
      6,
      new Date(aralik[0]),
      new Date(aralik[1]),
    );
    const acik = await Promise.all(
      dalgalar.map((d) => this.tekBasinaAcik(user, d.surveyId, d.id)),
    );
    // Gönderim başına: raporun o gönderim için verdiği parti ve soru sınırıyla (O5, O15).
    // Rapor tek başına açmıyorsa puan zaten verilmez; sorgu da yapılmaz.
    const satirlar = (
      await Promise.all(
        dalgalar.map((d, i) => {
          const a = acik[i];
          return a
            ? this.repo.puanSatirlari(
                b,
                [d.id],
                { dalgalar: [d.id], partiler: [a.parti ?? HEPSI] },
                a.cevap,
              )
            : Promise.resolve([]);
        }),
      )
    ).flat();
    const puan = new Map<string, number[]>();
    for (const r of satirlar) {
      const p = olcekPuani(r, r.value);
      if (p !== null) puan.set(r.waveId, [...(puan.get(r.waveId) ?? []), p]);
    }
    return dalgalar.map((d, i) => {
      const esik = d.privacy === 'named' ? 1 : raporEsigi([d.minGroup]);
      const xs = puan.get(d.id) ?? [];
      const a = acik[i];
      const yeterli = !!a && Math.min(d.visible, a.gorunur) >= esik;
      return {
        id: d.id,
        surveyId: d.surveyId,
        surveyTitle: d.surveyTitle,
        sentAt: new Date(d.opensAt).toISOString(),
        sent: d.sent,
        completed: d.completed,
        rate: oran(d.completed, d.sent),
        score:
          yeterli && xs.length
            ? Math.round((xs.reduce((a, x) => a + x, 0) / xs.length) * 10) / 10
            : null,
        lowSample: !yeterli,
      };
    });
  }

  /** Etkin kural yoksa null (kart görünmez). */
  async automations(user: SessionUser) {
    const b = await this.bakan(user);
    const kural = await this.repo.etkinKural(b);
    if (!kural) return null;
    const simdi = Date.now();
    const [son7, takip] = await Promise.all([
      this.repo.dalgalar(b, new Date(simdi - 7 * GUN), new Date(simdi), {
        automation: true,
      }),
      this.repo.takipBekleyen(b),
    ]);
    const sent = son7.reduce((n, d) => n + d.sent, 0);
    // Oran yalnız isimli otomatik gönderimlerden (anonimde tamamlanma sayılmaz)
    const isimli = son7.filter((d) => !d.anonAuto);
    const completed = isimli.reduce((n, d) => n + d.completed, 0);
    return {
      ruleCount: kural,
      sentLast7: sent,
      rateLast7:
        oran(
          completed,
          isimli.reduce((n, d) => n + d.sent, 0),
        ) ?? 0,
      followUps: takip,
    };
  }

  /** Yalnız süper yönetici. */
  async system(user: SessionUser) {
    if (!user.isSuperAdmin)
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    const [b, pendingUsers, no2fa, channels, failedJobs] = await Promise.all([
      this.bakiye.oku(user.tenantId),
      this.repo.bekleyenKullanici(user.tenantId),
      this.repo.ikiAsamasiz(user.tenantId),
      this.kanallar(user.tenantId),
      this.repo.basarisizIsler(user.tenantId),
    ]);
    return {
      smsBalance: b.balance,
      smsLow: SmsBalanceService.dusuk(b),
      pendingUsers,
      no2fa,
      channels,
      scheduler: this.zamanlayici.durum(),
      failedJobs,
    };
  }

  /**
   * Deneme hakkı biten otomatik işleri (aksiyon tetikleyicisi, portal talebi) sayaçları sıfırlayıp kuyruğa geri alır.
   * Yalnız süper yönetici; kayda yalnız kaç iş alındığı yazılır.
   */
  async retryFailed(user: SessionUser, ip: string | null) {
    if (!user.isSuperAdmin)
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    return this.repo.transaction(async (trx) => {
      const alinan = await this.repo.basarisizlariKuyrugaAl(trx, user.tenantId);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'system.retry_failed',
        meta: alinan,
        ip,
      });
      return alinan;
    });
  }

  /**
   * Kanal durumu (Sistem kartı). connected: gerçek sağlayıcı · test: deneme sürücüsü (gerçekte
   * gitmez) · env: e-posta .env yedeğinden · off: WhatsApp kapalı · none: hesap yok.
   * Gizli değer okunmaz; yalnız son başarı zamanı ve son hata kodu.
   */
  private async kanallar(tenantId: string) {
    const [sms, wa, posta, waAcik] = await Promise.all([
      this.hesaplar.gorunumu(tenantId, 'sms'),
      this.hesaplar.gorunumu(tenantId, 'whatsapp'),
      this.hesaplar.gorunumu(tenantId, 'email'),
      this.whatsapp.acikMi(tenantId),
    ]);
    const satir = (
      channel: Kanal,
      h: typeof sms,
      state: 'connected' | 'test' | 'env' | 'off' | 'none',
    ) => ({
      channel,
      state,
      lastSuccessAt: h?.lastSuccessAt ?? null,
      lastErrorCode: h?.lastErrorCode ?? null,
      // WhatsApp webhook: kuruluysa Meta'dan son bildirim (boşsa Meta bize hiç ulaşmadı)
      webhook:
        channel === 'whatsapp' && h?.webhookSet
          ? { lastAt: h.lastWebhookAt }
          : null,
    });
    const gercek = (h: typeof sms, saglayici: string) =>
      h ? (h.provider === saglayici ? 'connected' : 'test') : 'none';
    // Ayarlar'da hesap yoksa SMS .env yedeğiyle (SMS_PROVIDER) çalışır; bakiye de oradan okunur
    const smsDurum = sms
      ? sms.provider === 'log'
        ? 'test'
        : 'connected'
      : this.smsKurucu.ortamHesabi().provider !== 'log'
        ? 'env'
        : 'none';
    const postaDurum = posta
      ? gercek(posta, 'smtp')
      : ortamSmtp((k) => this.cfg.get<string>(k))
        ? 'env'
        : 'none';
    return [
      satir('sms', sms, smsDurum),
      satir('whatsapp', wa, waAcik ? gercek(wa, 'meta') : 'off'),
      satir('email', posta, postaDurum),
    ];
  }
}
