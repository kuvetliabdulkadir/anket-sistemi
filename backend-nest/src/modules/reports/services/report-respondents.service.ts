// Kişi bazlı ve soru bazlı döküm (Faz 4 / 4.7, K6–K7). Yalnız isimli ankette.
// Sıra: erişim (404) → anonimse 409 REPORT_ANONYMOUS (açılan bir şey yok, kayda yazılmaz)
// → K6 kapısı: izin → 2FA → gerekçe → taze kod (reddedilen deneme kaydedilir) → veri → kayıt.
// Kayıtta kişi adı ya da cevap yok; yalnız ne açıldığı (cevap kimliği, soru, sayı).
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { soruBirlestir, type SoruMeta } from '../lib/question-meta.js';
import {
  adaGore,
  cevapGruplari,
  METIN,
  satirlar,
  type DokumParcasi,
} from '../lib/respondent-lines.js';
import { SAYFA } from '../lib/comments.js';
import { ReportQuestionsRepository } from '../repositories/report-questions.repository.js';
import {
  ReportRespondentsRepository,
  type DokumKisisi,
} from '../repositories/report-respondents.repository.js';
import { RawGateService } from './raw-gate.service.js';
import { ReportCommentsService } from './report-comments.service.js';
import {
  reportErrors,
  ReportContextService,
} from './report-context.service.js';

const KISI_IZNI = 'report.respondentList';
const SORU_IZNI = 'report.questionRespondents';
const HAM_IZNI = 'report.rawComments';
const anonim409 = () => new ApiError(HttpStatus.CONFLICT, 'REPORT_ANONYMOUS');

/** Soru bu kişiye gösterildi mi? Sürümünde yoksa hayır; koşullu ve boşsa bilinemez → hayır. */
const gosterildi = (q: SoruMeta, k: DokumKisisi, cevapVar: boolean) =>
  cevapVar || (q.versionIds.includes(k.versionId) && !q.conditional);

@Injectable()
export class ReportRespondentsService {
  constructor(
    private readonly ctx: ReportContextService,
    private readonly kapi: RawGateService,
    private readonly repo: ReportRespondentsRepository,
    private readonly sorularRepo: ReportQuestionsRepository,
    private readonly yorumlar: ReportCommentsService,
  ) {}

  /** Erişim → isimli mi → kapı; geçerse bağlam, kişiler, kaynak adları ve kayıt yazıcı. */
  private async ac(
    user: SessionUser,
    anketId: string,
    wave: string | null,
    izin: string,
    action: AuditAction,
    justification: string | undefined,
    ip: string | null,
  ) {
    const b = await this.ctx.baglam(user, anketId, wave);
    // Anonimlik kilitten önce: anonim ankette yanıt cevap sayısına göre değişmesin
    if (b.anonim) throw anonim409();
    if (b.locked) throw reportErrors.locked();
    const istek = { izin, action, anketId: b.anket.id, justification, ip };
    const gerekce = await this.kapi.gec(user, b.izin(izin), istek);
    const dalgalar = b.secili.flatMap((x) => x.dalgalar);
    const kaynakAdi = new Map(
      b.secili.flatMap((x) => x.dalgalar.map((d) => [d, x.name] as const)),
    );
    const kisiler = await this.repo.kisiler(dalgalar, b.k);
    const oge = (k: DokumKisisi) => ({
      id: k.id,
      name: k.name,
      unit: k.unit,
      personType: k.personType,
      wave: kaynakAdi.get(k.waveId) ?? '',
      completedAt: k.completedAt,
    });
    const kaydet = (meta: Record<string, unknown>) =>
      this.kapi.kaydet(user, istek, gerekce, meta);
    const sorular = async () =>
      soruBirlestir(await this.sorularRepo.sorular(dalgalar));
    return { b, istek, kisiler, oge, kaydet, sorular };
  }

  /** Cevap → parçaları (metin maskeli; ham istenirse çözülmüş). */
  private async parcalar(cevaplar: string[], ham = false) {
    const ps = await this.repo.parcalar(cevaplar);
    const acik = ham
      ? await this.yorumlar.hamlar(
          ps.flatMap((p) => (p.commentId ? [p.commentId] : [])),
        )
      : null;
    const out = new Map<string, DokumParcasi[]>();
    for (const p of ps) {
      const x = {
        ...p,
        text: (p.commentId && acik?.get(p.commentId)) || p.text,
      };
      out.set(`${p.responseId}|${p.lineage}`, [
        ...(out.get(`${p.responseId}|${p.lineage}`) ?? []),
        x,
      ]);
    }
    return (cevap: string, lineage: string) =>
      out.get(`${cevap}|${lineage}`) ?? [];
  }

  async list(
    user: SessionUser,
    anketId: string,
    q: { wave?: string; q?: string; page?: number; justification?: string },
    ip: string | null,
  ) {
    const x = await this.ac(
      user,
      anketId,
      q.wave ?? null,
      KISI_IZNI,
      'report.respondentListOpened',
      q.justification,
      ip,
    );
    const t = (q.q ?? '').trim().toLocaleLowerCase('tr');
    const items = adaGore(
      x.kisiler
        .map(x.oge)
        .filter(
          (k) =>
            !t || `${k.name} ${k.unit}`.toLocaleLowerCase('tr').includes(t),
        ),
    );
    const sayfa = q.page ?? 1;
    // Liste açılışı bir kez yazılır; arama ve sayfa değişimi ayrı olay sayılmaz
    if (!t && sayfa === 1) await x.kaydet({ count: items.length });
    return {
      items: items.slice((sayfa - 1) * SAYFA, sayfa * SAYFA),
      total: items.length,
      pageSize: SAYFA,
    };
  }

  async detail(
    user: SessionUser,
    anketId: string,
    cevapId: string,
    justification: string | undefined,
    ip: string | null,
  ) {
    const x = await this.ac(
      user,
      anketId,
      null,
      KISI_IZNI,
      'report.respondentAnswersOpened',
      justification,
      ip,
    );
    const k = x.kisiler.find((y) => y.id === cevapId);
    if (!k) throw reportErrors.notFound();
    const [sorular, ps] = await Promise.all([
      x.sorular(),
      this.parcalar([k.id]),
    ]);
    const answers = sorular.map((q, i) => {
      const s = satirlar(q, ps(k.id, q.lineage));
      const shown = gosterildi(q, k, s !== null);
      return {
        questionId: q.id,
        no: i + 1,
        text: q.text,
        section: q.section ?? '',
        shown,
        answer: shown ? s : null,
      };
    });
    await x.kaydet({ respondent: k.id });
    return { ...x.oge(k), answers };
  }

  /** Excel "Kişiler" sayfası: tek açılış olarak kaydedilir; ham metin ayrıca ham yorum izni ister. */
  async table(
    user: SessionUser,
    anketId: string,
    q: { wave?: string; raw?: string; justification?: string },
    ip: string | null,
  ) {
    const x = await this.ac(
      user,
      anketId,
      q.wave ?? null,
      KISI_IZNI,
      'report.respondentTableExported',
      q.justification,
      ip,
    );
    const ham = q.raw === '1';
    if (ham) {
      await this.kapi.gec(user, x.b.izin(HAM_IZNI), {
        ...x.istek,
        izin: HAM_IZNI,
      });
    }
    const [sorular, ps] = await Promise.all([
      x.sorular(),
      this.parcalar(
        x.kisiler.map((k) => k.id),
        ham,
      ),
    ]);
    await x.kaydet({ count: x.kisiler.length, ...(ham ? { raw: true } : {}) });
    return {
      questions: sorular.map((s, i) => ({ no: i + 1, text: s.text })),
      rows: adaGore(
        x.kisiler.map((k) => ({
          ...x.oge(k),
          answers: sorular.map(
            (s) => satirlar(s, ps(k.id, s.lineage))?.join(' | ') ?? null,
          ),
        })),
      ),
    };
  }

  /** "Bu cevabı kimler verdi"; açık uçlu sorularda grup olmaz (404). */
  async question(
    user: SessionUser,
    anketId: string,
    soruId: string,
    q: { wave?: string; justification?: string },
    ip: string | null,
  ) {
    const x = await this.ac(
      user,
      anketId,
      q.wave ?? null,
      SORU_IZNI,
      'report.questionRespondentsOpened',
      q.justification,
      ip,
    );
    const soru = (await x.sorular()).find((s) => s.id === soruId);
    if (!soru || soru.type === 'photo' || METIN.includes(soru.type)) throw reportErrors.notFound();
    const ps = await this.parcalar(x.kisiler.map((k) => k.id));
    const harita = new Map(
      x.kisiler.map((k) => [k.id, ps(k.id, soru.lineage)]),
    );
    const kisi = (k: DokumKisisi) => ({ id: k.id, name: k.name, unit: k.unit });
    const bos = x.kisiler.filter(
      (k) => !harita.get(k.id)!.length && gosterildi(soru, k, false),
    );
    await x.kaydet({ questionId: soru.id });
    return {
      questionId: soru.id,
      groups: cevapGruplari(soru, x.kisiler.map(kisi), harita),
      skipped: adaGore(bos.map(kisi)),
    };
  }
}
