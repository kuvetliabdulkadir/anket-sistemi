// Aksiyon puanları (plan K5–K7, G6): başlangıç, ara ve sonuç puanı rapordan hesaplanır.
// Puanı yalnız raporu görebilen görür (sorumlu da olsa). Sonuç puanı, takip gönderimi bitince
// birimi tam gören biri detayı açtığında sabitlenir (okuma sırasında yazma bilinçli).
import { Injectable } from '@nestjs/common';
import type { Scope } from '../../auth/lib/scope.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { ReportBreakdownService } from '../../reports/services/report-breakdown.service.js';
import { birimKapsamda } from '../lib/action-permissions.js';
import {
  ActionsRepository,
  type AksiyonDetayi,
} from '../repositories/actions.repository.js';

/** Puanı okuyan: oturum, kapsamı ve report.view izni. */
export interface PuanOkuyan {
  user: SessionUser;
  scope: Scope;
  rapor: boolean;
}

@Injectable()
export class ActionScoreService {
  constructor(
    private readonly repo: ActionsRepository,
    private readonly raporlar: ReportBreakdownService,
  ) {}

  /** Başlangıç puanı (K5–K6): açanın raporda gördüğü hesapla; eşik altı / sayısal değil → boş. */
  async baslangic(
    user: SessionUser,
    surveyId: string | null,
    waveId: string | null,
    lineage: string | null,
    unitId: string | null,
  ) {
    const puan =
      surveyId && lineage
        ? await this.raporlar.questionScore(
            user,
            surveyId,
            waveId,
            lineage,
            unitId,
          )
        : null;
    return puan ? { ...puan, at: new Date().toISOString() } : null;
  }

  /**
   * Sonuç puanı (K7, G6): sabitlenmişse o; değilse takip gönderiminden okuyanın raporda gördüğü
   * hesapla. Takip gönderimi bittiyse ve okuyan birimi tam görüyorsa sabitlenir (sonra veri
   * saklama süresiyle silinse de sonuç kalır).
   */
  async sonuc(
    k: PuanOkuyan,
    d: AksiyonDetayi,
  ): Promise<{ outcome: Record<string, unknown> | null; final: boolean }> {
    if (d.outcome) return { outcome: d.outcome, final: true };
    if (!d.follow_up_wave_id || !d.survey_id || !d.question_lineage_id)
      return { outcome: null, final: false };
    const puan = await this.raporlar.questionScore(
      k.user,
      d.survey_id,
      d.follow_up_wave_id,
      d.question_lineage_id,
      d.unit_id,
    );
    if (!puan) return { outcome: null, final: false };
    const outcome = { ...puan, at: new Date().toISOString() };
    if (d.follow_up_done && birimKapsamda(k.scope, d.unit_path)) {
      await this.repo.setOutcome(d.id, outcome);
      return { outcome, final: true };
    }
    return { outcome, final: false };
  }

  /**
   * Başlangıç, ara ve sonuç puanı rapordan gelir; üçü de yalnız raporu görebilene gösterilir (sorumlu da olsa):
   * report.view + rapor erişimi (özel listede, göç 075) + birim kapsamı (anket sahibi ve sınırsız kapsam hepsini görür).
   */
  async gorur(k: PuanOkuyan, d: AksiyonDetayi): Promise<boolean> {
    if (!k.rapor) return false;
    if (!d.survey_id) return true;
    if (!(await this.repo.raporuGorur(d.survey_id, k.user.userId)))
      return false;
    if (k.scope.unlimited || birimKapsamda(k.scope, d.unit_path)) return true;
    return this.repo.anketSahibi(d.survey_id, k.user.userId);
  }
}
