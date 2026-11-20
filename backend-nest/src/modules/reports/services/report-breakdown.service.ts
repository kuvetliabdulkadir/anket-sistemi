// Karşılaştırma sekmesi (Faz 4 / 4.5): birim ağacı, bayi, kişi türü. Kilitliyken 409.
// Gizleme eşiği özetteki "threshold" ile aynı (isimlide kişi dökümü izniyle 0, K5).
import { Injectable } from '@nestjs/common';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { BreakdownQueryDto } from '../dto/report-query.dto.js';
import {
  altinda,
  birimGruplari,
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
      const ust =
        birimler.find((x) => x.id === q.parentId) ??
        (kokler.length === 1 ? kokler[0]! : null);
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
    const azMi = kapsam.length < esik;
    const tum = new Set(kapsam.map((c) => c.responseId));
    return {
      dims,
      measures: ms,
      kind: olcu?.kind ?? 'avg',
      path,
      rows: satirlar(gruplar, (g) => deger(g.cevaplar), esik),
      total: {
        n: azMi ? null : kapsam.length,
        value: azMi ? null : deger(tum),
      },
    };
  }
}
