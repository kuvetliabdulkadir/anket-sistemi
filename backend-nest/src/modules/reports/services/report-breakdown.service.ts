// Karşılaştırma sekmesi (Faz 4 / 4.5): birim ağacı, bayi, kişi türü. Kilitliyken 409.
// Gizleme eşiği özetteki "threshold" ile aynı (isimlide kişi dökümü izniyle 0, K5).
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { BreakdownQueryDto } from '../dto/report-query.dto.js';
import {
  altinda,
  birimGruplari,
  inilebilir,
  olcuDegeri,
  olculer,
  olcuSorulari,
  satirlar,
  yolBul,
  type Grup,
} from '../lib/breakdown.js';
import { soruBirlestir } from '../lib/question-meta.js';
import {
  ReportBreakdownRepository,
  type KirilimCevabi,
} from '../repositories/report-breakdown.repository.js';
import { ReportQuestionsRepository } from '../repositories/report-questions.repository.js';
import { ReportContextService } from './report-context.service.js';

type Boyut = 'unit' | 'dealer' | 'personType';

const gizliBirim = () => new ApiError(HttpStatus.NOT_FOUND, 'BREAKDOWN_UNIT_HIDDEN');

/** Aynı anahtarlı cevapları gruplar (bayi, kişi türü). */
function anahtarla(
  cevaplar: KirilimCevabi[],
  anahtar: (c: KirilimCevabi) => string | null,
  ad: (k: string) => string,
): Grup[] {
  const m = new Map<string, Set<string>>();
  for (const c of cevaplar) {
    const k = anahtar(c);
    if (k === null) continue;
    m.set(k, (m.get(k) ?? new Set()).add(c.responseId));
  }
  return [...m.entries()].map(([id, set]) => ({
    id,
    label: ad(id),
    cevaplar: set,
    hasChildren: false,
  }));
}

@Injectable()
export class ReportBreakdownService {
  constructor(
    private readonly ctx: ReportContextService,
    private readonly sorularRepo: ReportQuestionsRepository,
    private readonly repo: ReportBreakdownRepository,
  ) {}

  async breakdown(user: SessionUser, anketId: string, q: BreakdownQueryDto) {
    return (await this.hesapla(user, anketId, q)).sonuc;
  }

  /** Karşılaştırma + toplamda ÖLÇÜYE gerçekten cevap veren kişi sayısı (yanıt gövdesine girmez). */
  private async hesapla(user: SessionUser, anketId: string, q: BreakdownQueryDto) {
    const b = await this.ctx.acikBaglam(user, anketId, q.wave ?? null);
    const dalgalar = b.secili.flatMap((x) => x.dalgalar);
    const [soruSatirlari, cevaplar, puanlar, birimler, roller] =
      await Promise.all([
        this.sorularRepo.sorular(dalgalar),
        this.repo.cevaplar(dalgalar, b.k),
        this.repo.puanlar(dalgalar, b.k),
        this.repo.birimler(user.tenantId),
        this.repo.rolAdlari(user.tenantId),
      ]);

    const sorular = soruBirlestir(soruSatirlari);
    const ms = olculer(sorular);
    const olcu = ms.find((m) => m.id === q.measure) ?? ms[0];
    const qs = olcu ? olcuSorulari(sorular, olcu.id) : [];
    const deger = (set: ReadonlySet<string>) =>
      olcu ? olcuDegeri(qs, puanlar, set) : null;

    const dims: Boyut[] = ['unit'];
    if (cevaplar.some((c) => c.dealer)) dims.push('dealer');
    if (new Set(cevaplar.map((c) => c.personType)).size > 1)
      dims.push('personType');
    const dim: Boyut = dims.includes(q.dim as Boyut)
      ? (q.dim as Boyut)
      : 'unit';

    let gruplar: Grup[];
    let kapsam = cevaplar;
    let path: { id: string; label: string }[] = [];
    if (dim === 'unit') {
      // Tek kök birim varsa ondan başlanır (sahte API'deki gibi); yoksa kök düzeyi
      const kokler = birimler.filter((x) => !x.parentId);
      const baslangic = kokler.length === 1 ? kokler[0]! : null;
      const ust = birimler.find((x) => x.id === q.parentId) ?? baslangic;
      // Gizli satırın içine adresle inilemez (farktan gizli grup bulunurdu)
      if (
        ust &&
        ust !== baslangic &&
        !inilebilir(birimler, baslangic, ust, cevaplar, b.gosterimEsigi)
      )
        throw gizliBirim();
      if (ust) {
        kapsam = cevaplar.filter((c) => altinda(c.path, ust.path));
        path = yolBul(birimler, ust.id);
      }
      gruplar = birimGruplari(birimler, ust, kapsam);
    } else if (dim === 'dealer') {
      const ad = new Map(birimler.map((x) => [x.id, x.name]));
      // Toplam yalnız bayili cevaplar: bayisizler satırda yok, farktan bulunmasın
      kapsam = cevaplar.filter((c) => c.dealer);
      gruplar = anahtarla(
        kapsam,
        (c) => c.dealer,
        (k) => ad.get(k) ?? k,
      );
    } else {
      gruplar = anahtarla(
        cevaplar,
        (c) => c.personType,
        (k) => roller.get(k) ?? k,
      );
    }

    const esik = b.gosterimEsigi;
    // Bayide toplam yalnız bayili cevaplar: bayisizler eşik altındaysa "genel − bayi toplamı"
    // farkı onları ele verirdi, toplam gizlenir
    const bayisiz = dim === 'dealer' ? cevaplar.length - kapsam.length : 0;
    const tum = new Set(kapsam.map((c) => c.responseId));
    // Ölçüye cevap veren kişi: "n" tüm cevap sayısıdır, soruyu boş bırakanlar da sayılır
    const lineages = new Set(qs.map((x) => x.lineage));
    const olcuVeren = new Set(
      puanlar.filter((p) => lineages.has(p.lineage)).map((p) => p.responseId),
    );
    const say = (ids: Iterable<string>) => {
      let n = 0;
      for (const id of ids) if (olcuVeren.has(id)) n++;
      return n;
    };
    const cevapli = say(tum);
    const bayisizOlcu = dim === 'dealer' ? say(cevaplar.map((c) => c.responseId)) - cevapli : 0;
    // Eşik ölçüye cevap verenlere de uygulanır (isteğe bağlı/koşullu soruda birkaç kişinin puanı)
    const azMi =
      kapsam.length < esik ||
      (bayisiz > 0 && bayisiz < esik) ||
      (cevapli > 0 && cevapli < esik) ||
      (bayisizOlcu > 0 && bayisizOlcu < esik);
    return {
      cevapli,
      sonuc: {
        dims,
        measures: ms,
        kind: olcu?.kind ?? 'avg',
        path,
        rows: satirlar(gruplar, (g) => deger(g.cevaplar), esik, (g) => say(g.cevaplar)),
        total: {
          n: azMi ? null : kapsam.length,
          value: azMi ? null : deger(tum),
        },
      },
    };
  }

  /**
   * Aksiyon puanı (Faz 6 / 6.3, plan K5–K7): bir sorunun (soru kökü) bir birimdeki puanı.
   * Karşılaştırma sekmesinin "toplam" satırıyla AYNI hesap — eşik, kilit, kapsam aynen geçerli.
   * Puan yok (null): rapora erişim yok, kilitli, soru sayısal değil, eşik altı ya da istenen
   * gönderim tek başına seçilemiyor (anonimde seçici kapalıyken karışık sonuç verilmez).
   */
  async questionScore(
    user: SessionUser,
    anketId: string,
    waveId: string | null,
    lineage: string,
    unitId: string | null,
  ): Promise<{
    metric: 'avg' | 'nps';
    score: number;
    /** soruya GERÇEKTEN cevap veren sayısı (birim toplamı eşiğin altındaysa puan yok) */
    n: number;
    waveId: string | null;
  } | null> {
    try {
      const b = await this.ctx.acikBaglam(user, anketId, waveId, true);
      // Uç dışından çağrılır (aksiyon detayı/oluşturma): rapor izni burada da aranır
      if (!b.izin('report.view')) return null;
      // İstenen gönderim tek başına seçili olmalı (tek gönderimli raporda seçici kapalıdır ama
      // seçili küme zaten yalnız odur); karışık küme puanı verilmez
      const tekBasina =
        b.waveId === waveId ||
        (b.secili.length === 1 && b.secili[0]!.id === waveId);
      if (waveId && !tekBasina) return null;
      const sorular = soruBirlestir(
        await this.sorularRepo.sorular(b.secili.flatMap((x) => x.dalgalar)),
      );
      const soru = sorular.find((q) => q.lineage === lineage);
      if (!soru) return null;
      const olcu = olculer(sorular).find((m) => m.id === `q:${soru.id}`);
      if (!olcu) return null;
      const h = await this.hesapla(user, anketId, {
        wave: waveId ?? undefined,
        dim: 'unit',
        measure: olcu.id,
        parentId: unitId ?? undefined,
      });
      const r = h.sonuc;
      if (r.total.n === null || r.total.value === null) return null;
      // Az kişi cevapladıysa puan o kişilerin ayrıntısını verir: gösterim eşiğinin altı gizli
      if (b.gosterimEsigi > 0 && h.cevapli < b.gosterimEsigi) return null;
      return {
        metric: olcu.kind,
        score: r.total.value,
        n: h.cevapli,
        waveId,
      };
    } catch (e) {
      // Erişim yok (404) ya da kilitli (409): puan gösterilmez, aksiyon yine açılır
      if (e instanceof ApiError) return null;
      throw e;
    }
  }

  /** Anketin en son rapor kaynağı (otomatik gönderimde aynı kurala ait gönderimler tek kaynaktır): zamanlayıcı bununla puan ister. */
  async sonKaynak(user: SessionUser, anketId: string): Promise<{ id: string; dalgalar: string[] } | null> {
    try {
      const b = await this.ctx.acikBaglam(user, anketId, null, true);
      const k = b.ks[b.ks.length - 1];
      return k ? { id: k.id, dalgalar: k.dalgalar } : null;
    } catch (e) {
      if (e instanceof ApiError) return null;
      throw e;
    }
  }
}
