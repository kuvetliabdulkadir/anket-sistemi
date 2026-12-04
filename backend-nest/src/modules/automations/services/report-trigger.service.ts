// Tetikleyici 2: toplu rapor. Zamanlayıcı her turda "report_low_score" kurallarını gezer; ankete ait en son
// gönderimde, cevabı olan her birimin soru puanına bakar (rapor ekranıyla AYNI hesap: questionScore —
// eşik, kilit, anonimlik oradan gelir; eşik altı grup null döner ve aksiyon açılmaz).
// Puan eşiğin altında ve n >= minN ise yönlendirme çözülür, aksiyon açılır. Aynı kural+birim için AÇIK
// aksiyon varken yenisi açılmaz (göç 065 kısmi tekil indeks). Hata bir kuralı atlatır, turu bozmaz.
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { ActionNotifyService } from '../../actions/services/action-notify.service.js';
import { PortalService } from '../../portal/portal.service.js';
import { ReportBreakdownService } from '../../reports/services/report-breakdown.service.js';
import { SchedulerService } from '../../scheduler/services/scheduler.service.js';
import { puan10, yolCoz, type YolBaglami, type YolSatiri } from '../lib/action-routing.js';
import { ActionRulesRepository, type AksiyonKurali } from '../repositories/action-rules.repository.js';

/** Zamanlayıcı için sistem oturumu: kurumun tüm kapsamını görür (süper yönetici), gerçek kullanıcı değildir. */
const sistemOturumu = (tenantId: string): SessionUser => ({
  sessionId: '0', userId: '0', tenantId, name: 'Sistem', email: null, isSuperAdmin: true,
  mustChangePassword: false, stepupAt: null, codeStepupAt: null, totpConfirmed: false, totpPending: false,
});

@Injectable()
export class ReportTriggerService implements OnModuleInit {
  private readonly log = new Logger('RaporKuralı');

  constructor(
    private readonly repo: ActionRulesRepository,
    private readonly rapor: ReportBreakdownService,
    private readonly bildirim: ActionNotifyService,
    private readonly portal: PortalService,
    private readonly scheduler: SchedulerService,
  ) {}

  onModuleInit(): void {
    this.scheduler.adimEkle((simdi, kiraci) => this.tur(simdi, kiraci));
  }

  /** Zamanlayıcı adımı. Döner: açılan aksiyon sayısı. */
  async tur(_simdi = new Date(), kiraci: string | null = null): Promise<number> {
    let acilan = 0;
    for (const k of await this.repo.raporKurallari(kiraci)) {
      try {
        acilan += await this.kuralTara(k);
      } catch (e) {
        this.log.warn(`Kural ${k.id} taranamadı: ${(e as Error).message}`);
      }
    }
    acilan += await this.otomatikTur(kiraci);
    return acilan;
  }

  /** Kurum başına son otomatik tarama anı: pahalı tarama saatte bir (yeniden başlatmada sıfırlanır, tekilleştirme korur) */
  private readonly sonOtomatik = new Map<string, number>();

  /**
   * Kuralsız otomatik toplu mod (göç 067): ayarı açık kurumlarda, son 2 günde yeni cevap gelen ve elle kuralı
   * olmayan anketlerin her puanlanabilir sorusu için cevaplı birimlere bakılır. Puan eşiğin altında, n >= minN ise
   * aksiyon açılır (sorumlu = birim yöneticisi, yoksa anketi oluşturan). Aynı birim+soru için açıkken yenisi açılmaz.
   */
  private async otomatikTur(kiraci: string | null): Promise<number> {
    let acilan = 0;
    for (const { tenantId, ayar } of await this.repo.otomatikKurumlar(kiraci)) {
      if (Date.now() - (this.sonOtomatik.get(tenantId) ?? 0) < 60 * 60 * 1000) continue;
      this.sonOtomatik.set(tenantId, Date.now());
      const oturum = sistemOturumu(tenantId);
      for (const anketId of await this.repo.yeniCevapliAnketler(tenantId)) {
        try {
          if (await this.repo.elleKuralVar(tenantId, anketId)) continue;
          const anket = await this.repo.anketBilgisi(tenantId, anketId);
          const kaynak = await this.rapor.sonKaynak(oturum, anketId);
          if (!anket || !kaynak) continue;
          const dalga = kaynak.dalgalar[kaynak.dalgalar.length - 1]!;
          const sorular = await this.repo.puanSorulari(dalga);
          const birimler = await this.repo.cevapliBirimler(tenantId, kaynak.dalgalar);
          for (const lineage of sorular)
            for (const b of birimler) {
              const p = await this.rapor.questionScore(oturum, anketId, kaynak.id, lineage, b.id);
              if (!p || p.n < ayar.minN || puan10(p.metric, p.score) >= ayar.threshold) continue;
              const sorumlu = (await this.repo.yoneticiBul(tenantId, b.id)) ?? anket.ownerId;
              const baslik = `Düşük puan: ${b.name} — ${anket.title}`;
              const id = await this.repo.aksiyonAcOtomatik({
                tenantId, ownerId: sorumlu, title: baslik, description: null, unitId: b.id, waveId: dalga,
                surveyId: anketId, autoKind: 'unit_low', invitationId: null, lineage, baseline: { score: p.score, n: p.n },
              });
              if (!id) continue;
              acilan++;
              await this.portal.kuyrugaAl(tenantId, id);
              this.bildirim.atandi({ actionId: id, ownerId: sorumlu, atayan: 'Otomatik', baslik, sonTarih: null });
            }
        } catch (e) {
          this.log.warn(`Otomatik tarama anket ${anketId}: ${(e as Error).message}`);
        }
      }
    }
    return acilan;
  }

  private async kuralTara(k: AksiyonKurali & { tenantId: string }): Promise<number> {
    const c = k.condition;
    if (c.kind !== 'report_low_score' || !c.lineage || c.threshold === undefined || !c.minN) return 0;
    const oturum = sistemOturumu(k.tenantId);
    // Otomatik gönderimde aynı kurala ait gönderimler TEK rapor kaynağıdır: puan kaynak kimliğiyle istenir
    const kaynak = await this.rapor.sonKaynak(oturum, k.surveyId);
    if (!kaynak) return 0;
    const dalga = kaynak.dalgalar[kaynak.dalgalar.length - 1]!;
    const anket = await this.repo.anketBilgisi(k.tenantId, k.surveyId);
    const birimler = await this.repo.cevapliBirimler(k.tenantId, kaynak.dalgalar);
    const yolBirimleri = k.routes.flatMap((y) => (y.match.kind === 'unit' && y.match.unitId ? [y.match.unitId] : []));
    const yollar = await this.repo.birimYollari(k.tenantId, yolBirimleri);
    let acilan = 0;
    for (const b of birimler) {
      try {
        const p = await this.rapor.questionScore(oturum, k.surveyId, kaynak.id, c.lineage, b.id);
        if (!p || p.n < c.minN || puan10(p.metric, p.score) >= c.threshold) continue;
        // Yönlendirme hedef bulamazsa anketi oluşturan (yedek sorumlu): düşük puan sessizce kaybolmaz
        const sorumlu = (await this.sorumluBul(k, b, yollar)) ?? anket?.ownerId ?? null;
        if (!sorumlu) continue;
        const id = await this.repo.aksiyonAcBirim({
          tenantId: k.tenantId, ownerId: sorumlu, title: k.titleTpl, description: k.descTpl, unitId: b.id,
          waveId: dalga, surveyId: k.surveyId, priority: k.priority, dueDays: k.dueDays, ruleId: k.id,
          lineage: c.lineage, baseline: { score: p.score, n: p.n },
        });
        if (!id) continue;
        acilan++;
        await this.portal.kuyrugaAl(k.tenantId, id);
        this.bildirim.atandi({ actionId: id, ownerId: sorumlu, atayan: 'Otomatik kural', baslik: k.titleTpl, sonTarih: null });
      } catch (e) {
        this.log.warn(`Kural ${k.id} birim ${b.id}: ${(e as Error).message}`);
      }
    }
    return acilan;
  }

  /** Yönlendirme: "cevaplayanın birimi" burada puanı düşen birimdir. Hedef bulunamazsa sıradaki uyan satır. */
  private async sorumluBul(
    k: AksiyonKurali & { tenantId: string },
    birim: { id: string; path: string },
    yollar: ReadonlyMap<string, string>,
  ): Promise<string | null> {
    const baglam: YolBaglami = { attributes: {}, respondentUnitPath: birim.path, unitPaths: yollar };
    let kalan: readonly YolSatiri[] = k.routes;
    while (kalan.length) {
      const y = yolCoz(kalan, baglam);
      if (!y) return null;
      const u = await this.hedef(k.tenantId, birim.id, y);
      if (u) return u;
      kalan = kalan.filter((x) => x.position > y.position);
    }
    return null;
  }

  private async hedef(tenantId: string, birimId: string, y: YolSatiri): Promise<string | null> {
    switch (y.targetKind) {
      case 'user':
        return y.targetUserId;
      case 'unit_manager':
        return y.targetUnitId ? this.repo.yoneticiBul(tenantId, y.targetUnitId) : null;
      case 'respondent_unit_manager':
        return this.repo.yoneticiBul(tenantId, birimId);
      default:
        return null; // field_person: toplu kuralda olay alanı yok
    }
  }
}
