// Rapor uçlarının iş kuralları (Faz 4). 4.3a: liste; 4.3b: özet.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import type { ReportListQueryDto } from '../dto/report-query.dto.js';
import {
  esikUygulanir,
  raporEsigi,
  raporKilitli,
  sonrakiPartiyeKalan,
} from '../lib/privacy-rules.js';
import {
  kaynaklar,
  oncekiKaynak,
  seciciAcik,
  secim,
  type Kaynak,
} from '../lib/report-sources.js';
import {
  boyutlar,
  gunluk,
  kpiSeti,
  type KpiSeti,
} from '../lib/report-summary.js';
import {
  DURUM,
  DURUM_TERS,
  guncellemeZamani,
  listeOgesi,
  type ReportListItem,
  type ReportStatus,
} from '../lib/report-view.js';
import { ReportListRepository } from '../repositories/report-list.repository.js';
import {
  ReportSummaryRepository,
  type KapsamKosulu,
} from '../repositories/report-summary.repository.js';
import { ReleaseService } from './release.service.js';

const DONEM_GUN: Record<string, number> = { '30d': 30, '90d': 90, year: 365 };

export const reportErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'REPORT_NOT_FOUND'),
};

/** KPI değeri + önceki gönderimdeki karşılığı. */
const kv = (deger: number | null, onceki: number | null | undefined) =>
  deger === null ? null : { value: deger, previous: onceki ?? null };

@Injectable()
export class ReportsService {
  constructor(
    private readonly perms: PermissionsService,
    private readonly listRepo: ReportListRepository,
    private readonly repo: ReportSummaryRepository,
    private readonly release: ReleaseService,
  ) {}

  /** Durum verilmezse arşiv gizli (sözleşme). */
  async list(
    user: SessionUser,
    q: ReportListQueryDto,
  ): Promise<{ items: ReportListItem[] }> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const durum =
      q.status && q.status !== 'all'
        ? [DURUM_TERS[q.status as ReportStatus]]
        : ['live', 'closed'];
    const satirlar = await this.listRepo.list(
      user.tenantId,
      user.userId,
      yetki.scope,
      {
        states: durum,
        categoryId: q.categoryId ?? null,
        periodDays: q.period ? (DONEM_GUN[q.period] ?? null) : null,
      },
    );
    const simdi = new Date();
    return { items: satirlar.map((r) => listeOgesi(r, simdi)) };
  }

  /**
   * Rapor özeti. Sıra: erişim (yoksa 404) → bekleyen partiler dağıtılır (elle kapatılan anket
   * zamanlayıcıyı beklemesin) → kaynaklar → seçim → eşik ve kilit → hesaplar → görüntüleme kaydı.
   */
  async summary(
    user: SessionUser,
    anketId: string,
    istenen: string | null,
    ip: string | null,
  ) {
    if (!/^\d{1,18}$/.test(anketId)) throw reportErrors.notFound();
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const anket = await this.repo.access(
      user.tenantId,
      anketId,
      user.userId,
      yetki.scope,
    );
    if (!anket) throw reportErrors.notFound();
    await this.release.release(anketId);

    const k: KapsamKosulu = {
      tumu: anket.sahip || yetki.scope.unlimited,
      scope: yetki.scope,
    };
    const ks = kaynaklar(await this.repo.waves(anketId, k));
    if (!ks.length) throw reportErrors.notFound();

    const izin = (p: string) => yetki.permissions.includes(p);
    const anonim = anket.privacy !== 'named';
    const acik = seciciAcik(ks, anonim);
    const { secili, waveId } = secim(ks, istenen, acik);
    const top = (f: (x: Kaynak) => number) =>
      secili.reduce((n, x) => n + f(x), 0);

    const esik = raporEsigi(secili.flatMap((x) => x.minGroups));
    const gorunur = top((x) => x.gorunur);
    const locked = raporKilitli({ anonim, gorunur, esik });
    const kapali = ['closed', 'archived'].includes(anket.state);

    const govde = {
      surveyId: anket.id,
      title: anket.title,
      subtitle: anket.subtitle ?? '',
      privacy: anonim ? ('anonymous' as const) : ('named' as const),
      status: DURUM[anket.state] ?? 'active',
      // İsimlide eşik bakan kişinin iznine bağlı (K5); 0 = gizleme yok
      threshold: esikUygulanir({
        anonim,
        kisiDokumuIzni: izin('report.respondentList'),
      })
        ? esik
        : 0,
      waves: ks.map((x) => ({ id: x.id, name: x.name, selectable: acik })),
      waveId,
      locked,
      delivery: {
        sent: top((x) => x.sent),
        delivered: top((x) => x.delivered),
      },
      canExport: izin('report.export') && !locked,
      canRawComments: izin('report.rawComments'),
      canRespondents: !anonim && izin('report.respondentList'),
      canQuestionRespondents: !anonim && izin('report.questionRespondents'),
    };

    await this.repo.recordView(user.tenantId, user.userId, anketId, ip);

    // Kilitliyken hiçbir sonuç ve katılım sayısı gitmez (K16)
    if (locked) {
      return {
        ...govde,
        participation: null,
        snapshot: null,
        kpis: null,
        daily: [],
        dimensions: [],
        dimensionSource: 'tag' as const,
        hasComments: false,
      };
    }

    const dalgalar = secili.flatMap((x) => x.dalgalar);
    const sorular = new Map(
      (await this.repo.questions(dalgalar)).map((q) => [q.id, q]),
    );
    const puanlar = await this.repo.scores(dalgalar, k);
    const simdi = kpiSeti(sorular, puanlar);
    const onceki = oncekiKaynak(ks, waveId);
    const eski = onceki ? await this.kaynakKpi(onceki, k) : null;
    const gun = await this.repo.days(dalgalar, k);
    const invited = top((x) => x.invited);
    const completed = top((x) => x.n);

    // Anlık görüntü yalnız açık anonim ankette: kapanınca adım kalkar, rapor "canlı" (K3)
    let snapshot: { count: number; at: string; nextIn: number } | null = null;
    if (anonim && !kapali) {
      const d = await this.release.durum(anketId);
      snapshot = {
        count: gorunur,
        at:
          guncellemeZamani(true, gun.sonGun, null, new Date()) ??
          new Date().toISOString(),
        nextIn:
          sonrakiPartiyeKalan({
            n: d.n,
            esik: d.esik,
            adim: d.adim,
            kapali,
          }) ?? 0,
      };
    }

    return {
      ...govde,
      participation: { invited, completed },
      snapshot,
      kpis: {
        participationRate: invited
          ? Math.round((completed / invited) * 100)
          : 0,
        average: kv(simdi.average, eski?.average),
        nps: kv(simdi.nps, eski?.nps),
        positive: kv(simdi.positive, eski?.positive),
      },
      daily: gunluk(gun.gunler, anonim, esik),
      ...boyutlar(sorular, puanlar),
      hasComments: gun.yorumVar,
    };
  }

  /** Önceki kaynağın KPI'ları; anonimde o kaynak eşik altıysa karşılaştırma verilmez. */
  private async kaynakKpi(x: Kaynak, k: KapsamKosulu): Promise<KpiSeti | null> {
    if (x.gorunur < raporEsigi(x.minGroups)) return null;
    const sorular = new Map(
      (await this.repo.questions(x.dalgalar)).map((q) => [q.id, q]),
    );
    return kpiSeti(sorular, await this.repo.scores(x.dalgalar, k));
  }
}
