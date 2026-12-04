// Tetikleyici 1: bir cevap gelince, ankete bağlı aktif aksiyon kurallarını değerlendirir ve uyanlar için aksiyon açar.
// Yalnız İSİMLİ gönderimlerde çalışır (anonim cevap tek başına aksiyona bağlanmaz; toplu tetikleyici sonraki adım).
// Hata cevabı bozmaz: çağıran try/catch ile sarar, burada da kural bazında yutulur ve loglanır.
// Yönlendirme: sıralı satırlar, ilk uyan; hedef bulunamazsa (yönetici yok vb.) sonraki satıra geçilir.
import { Injectable, Logger } from '@nestjs/common';
import { PortalService } from '../../portal/portal.service.js';
import { ActionNotifyService } from '../../actions/services/action-notify.service.js';
import {
  kosulSaglandi,
  yolCoz,
  type YolBaglami,
  type YolSatiri,
} from '../lib/action-routing.js';
import { ActionRulesRepository } from '../repositories/action-rules.repository.js';

export interface TetikBaglami {
  tenantId: string;
  surveyId: string;
  waveId: string;
  personId: string;
  invitationId: string;
  privacyMode: string;
  unitId: string;
  unitPath: string;
}

@Injectable()
export class ActionTriggerService {
  private readonly log = new Logger('AksiyonKuralı');

  constructor(
    private readonly repo: ActionRulesRepository,
    private readonly bildirim: ActionNotifyService,
    private readonly portal: PortalService,
  ) {}

  async afterSubmit(
    c: TetikBaglami,
    answers: Record<string, unknown>,
    tipler: ReadonlyMap<string, string>,
  ): Promise<boolean> {
    if (c.privacyMode !== 'named') return true;
    const kurallar = await this.repo.aktifler(c.tenantId, c.surveyId);
    if (!kurallar.length) return this.otomatik(c, answers, tipler);
    const alanlar = await this.repo.olayAlanlari(c.waveId, c.personId);
    let tamam = true; // false → çağıran yeniden dener (aksiyon açma tekil indeksle güvenli: tekrar çalışmak çift kayıt açmaz)
    for (const k of kurallar) {
      try {
        if (!kosulSaglandi(k.condition, answers, tipler)) continue;
        // Yönlendirme hedef bulamazsa anketi oluşturan (yedek sorumlu): düşük puan sessizce kaybolmaz
        const sorumlu = (await this.sorumluBul(c, k.routes, alanlar)) ?? (await this.repo.anketBilgisi(c.tenantId, c.surveyId))?.ownerId ?? null;
        if (!sorumlu) continue;
        const id = await this.repo.aksiyonAc({
          tenantId: c.tenantId,
          ownerId: sorumlu,
          title: k.titleTpl,
          description: k.descTpl,
          unitId: c.unitId,
          waveId: c.waveId,
          surveyId: c.surveyId,
          priority: k.priority,
          dueDays: k.dueDays,
          ruleId: k.id,
          invitationId: c.invitationId,
        });
        if (id) await this.portal.kuyrugaAl(c.tenantId, id);
        if (id)
          this.bildirim.atandi({ actionId: id, ownerId: sorumlu, atayan: 'Otomatik kural', baslik: k.titleTpl, sonTarih: null });
      } catch (e) {
        tamam = false;
        this.log.warn(`Kural ${k.id} aksiyon açamadı: ${(e as Error).message}`);
      }
    }
    return tamam;
  }

  /**
   * Kuralsız otomatik mod (göç 067): kurum ayarı açıksa ve ankette elle kural yoksa varsayılanlar çalışır.
   * Düşük puan (eşik altı) ve "iletişime geçelim: evet" ayrı aksiyon açar; sorumlu = cevaplayan birimin yöneticisi,
   * yoksa anketi oluşturan. Hata cevabı bozmaz (çağıran try/catch ile sarar, burada da loglanır).
   */
  private async otomatik(c: TetikBaglami, answers: Record<string, unknown>, tipler: ReadonlyMap<string, string>): Promise<boolean> {
    try {
      const ayar = await this.repo.otomatikAyar(c.tenantId);
      if (!ayar.enabled) return true;
      const anket = await this.repo.anketBilgisi(c.tenantId, c.surveyId);
      if (!anket) return true;
      const sorumlu = (await this.repo.yoneticiBul(c.tenantId, c.unitId)) ?? anket.ownerId;
      const turler: { kind: 'low_score' | 'follow_up'; baslik: string }[] = [];
      if (kosulSaglandi({ kind: 'low_score', threshold: ayar.threshold }, answers, tipler)) turler.push({ kind: 'low_score', baslik: `Düşük puan: ${anket.title}` });
      if (kosulSaglandi({ kind: 'follow_up_yes' }, answers, tipler)) turler.push({ kind: 'follow_up', baslik: `Müşteri iletişim istiyor: ${anket.title}` });
      for (const t of turler) {
        const id = await this.repo.aksiyonAcOtomatik({
          tenantId: c.tenantId, ownerId: sorumlu, title: t.baslik, description: null, unitId: c.unitId, waveId: c.waveId,
          surveyId: c.surveyId, autoKind: t.kind, invitationId: c.invitationId, lineage: null, baseline: null,
        });
        if (!id) continue;
        await this.portal.kuyrugaAl(c.tenantId, id);
        this.bildirim.atandi({ actionId: id, ownerId: sorumlu, atayan: 'Otomatik', baslik: t.baslik, sonTarih: null });
      }
      return true;
    } catch (e) {
      this.log.warn(`Otomatik aksiyon açılamadı: ${(e as Error).message}`);
      return false;
    }
  }

  /** Yönlendirmeyi çözer; hedef kullanıcı bulunamazsa sıradaki uyan satıra geçer (varsayılan en sonda). */
  private async sorumluBul(
    c: TetikBaglami,
    yollar: readonly YolSatiri[],
    alanlar: Record<string, unknown>,
  ): Promise<string | null> {
    const birimler = yollar.flatMap((y) => [y.match.kind === 'unit' ? y.match.unitId : undefined]).filter((x): x is string => !!x);
    const baglam: YolBaglami = {
      attributes: alanlar,
      respondentUnitPath: c.unitPath || null,
      unitPaths: await this.repo.birimYollari(c.tenantId, birimler),
    };
    let kalan = [...yollar];
    while (kalan.length) {
      const y = yolCoz(kalan, baglam);
      if (!y) return null;
      const u = await this.hedef(c, y, alanlar);
      if (u) return u;
      kalan = kalan.filter((x) => x.position > y.position);
    }
    return null;
  }

  private async hedef(c: TetikBaglami, y: YolSatiri, alanlar: Record<string, unknown>): Promise<string | null> {
    switch (y.targetKind) {
      case 'user':
        return y.targetUserId;
      case 'unit_manager':
        return y.targetUnitId ? this.repo.yoneticiBul(c.tenantId, y.targetUnitId) : null;
      case 'respondent_unit_manager':
        return this.repo.yoneticiBul(c.tenantId, c.unitId);
      case 'field_person': {
        const e = y.targetField ? alanlar[y.targetField] : null;
        return typeof e === 'string' && e ? this.repo.kullaniciEposta(c.tenantId, e) : null;
      }
    }
  }
}
