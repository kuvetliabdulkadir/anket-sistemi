// Rapor uçlarının iş kuralları (Faz 4). 4.3a: liste; 4.3b: özet. Sorular: report-questions.service.
import { Injectable } from '@nestjs/common';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import type { ReportListQueryDto } from '../dto/report-query.dto.js';
import { raporEsigi, sonrakiPartiyeKalan } from '../lib/privacy-rules.js';
import { oncekiKaynak, type Kaynak } from '../lib/report-sources.js';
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
import { ReportContextService } from './report-context.service.js';

const DONEM_GUN: Record<string, number> = { '30d': 30, '90d': 90, year: 365 };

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
    private readonly ctx: ReportContextService,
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

  /** Rapor özeti. Bağlam (erişim, dağıtım, seçim, kilit) ortak servisten. */
  async summary(
    user: SessionUser,
    anketId: string,
    istenen: string | null,
    ip: string | null,
  ) {
    const b = await this.ctx.baglam(user, anketId, istenen);
    const {
      anket,
      k,
      ks,
      secili,
      waveId,
      acik,
      anonim,
      esik,
      gorunur,
      locked,
      izin,
      top,
    } = b;
    const kapali = ['closed', 'archived'].includes(anket.state);

    const govde = {
      surveyId: anket.id,
      title: anket.title,
      subtitle: anket.subtitle ?? '',
      privacy: anonim ? ('anonymous' as const) : ('named' as const),
      status: DURUM[anket.state] ?? 'active',
      // İsimlide eşik bakan kişinin iznine bağlı (K5); 0 = gizleme yok
      threshold: b.gosterimEsigi,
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
      // Rapor erişimini anket sahibi ve süper yönetici yönetir (Erişimi yönet düğmesi).
      // Sahip anket sayfasına yönlendirilir; süper yönetici başkasının anketinde çekmeceyi raporda açar.
      canManageAccess: anket.sahip || user.isSuperAdmin,
      isOwner: anket.sahip,
    };

    await this.repo.recordView(user.tenantId, user.userId, anketId, ip);

    // Kilitliyken hiçbir sonuç ve katılım sayısı gitmez (K16)
    if (locked) {
      return {
        ...govde,
        participation: null,
        snapshot: null,
        kpis: null,
        periods: null,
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
    // Dönem çizgisi (Faz 6 / 6.8): gönderim başına puan, son 12 dönem. Anonimde yalnız seçici açıkken
    // (bütün gönderimler eşik üstü) — yoksa toplamdan farkla eşik altı dönemin puanı bulunabilirdi.
    const periods =
      ks.length >= 2 && (!anonim || acik)
        ? await Promise.all(
            ks.slice(-12).map(async (x) => {
              const p = await this.kaynakKpi(x, k);
              return {
                id: x.id,
                name: x.name,
                startAt: x.start?.toISOString() ?? null,
                n: p ? x.gorunur : null,
                average: p?.average ?? null,
                nps: p?.nps ?? null,
              };
            }),
          )
        : null;
    const gun = await this.repo.days(dalgalar, k);
    const invited = top((x) => x.invited);
    const completed = top((x) => x.n);

    // Anlık görüntü yalnız açık anonim ankette: kapanınca adım kalkar, rapor "canlı" (K3)
    let snapshot: {
      count: number;
      at: string;
      nextIn: number | null;
      limit: 'scope' | 'wave' | null;
    } | null = null;
    if (anonim && !kapali) {
      const d = await this.release.durum(anketId);
      snapshot = {
        count: gorunur,
        at:
          guncellemeZamani(true, gun.sonGun, null, new Date()) ??
          new Date().toISOString(),
        // Parti sınırlı izleyicide (O5, O12) anket geneli sayaç yanıltır: ekran açıklama gösterir
        limit: b.sinirli ? (b.sinirli === 'kapsam' ? 'scope' : 'wave') : null,
        nextIn: b.sinirli
          ? null
          : (sonrakiPartiyeKalan({
              n: d.n,
              esik: d.esik,
              adim: d.adim,
              kapali,
            }) ?? 0),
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
      periods,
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
