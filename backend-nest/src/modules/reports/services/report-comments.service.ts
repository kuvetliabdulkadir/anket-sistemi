// Yorumlar sekmesi (Faz 4 / 4.6): maskeli liste, ham liste (raw=1) ve tek yorumun ham hâli.
// Ham içerik yalnız RawGateService kapısından sonra çözülür (K6). Kilitliyken 409.
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decrypt, loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { CommentQueryDto } from '../dto/report-query.dto.js';
import {
  alanAdi,
  ara,
  enYeni,
  karistir,
  maskeliMi,
  opakKimlik,
  SAYFA,
  yorumGruplari,
} from '../lib/comments.js';
import { ReportCommentsRepository } from '../repositories/report-comments.repository.js';
import { RawGateService } from './raw-gate.service.js';
import {
  reportErrors,
  ReportContextService,
} from './report-context.service.js';

const HAM_IZNI = 'report.rawComments';

@Injectable()
export class ReportCommentsService {
  private anahtarlar?: { metin: Buffer; kimlik: Buffer };

  constructor(
    private readonly cfg: ConfigService,
    private readonly ctx: ReportContextService,
    private readonly repo: ReportCommentsRepository,
    private readonly kapi: RawGateService,
  ) {}

  private anahtar() {
    if (!this.anahtarlar) {
      const ana = loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY'));
      this.anahtarlar = {
        metin: deriveKey(ana, 'comment-text'),
        kimlik: deriveKey(ana, 'comment-id'),
      };
    }
    return this.anahtarlar;
  }

  /** Şifreli metni açar; açılamazsa (anahtar değişmiş) maskeli metin kalır. */
  private async hamlar(ids: string[]): Promise<Map<string, string>> {
    const ct = await this.repo.sifreliler(ids);
    const out = new Map<string, string>();
    for (const [id, paket] of ct) {
      try {
        out.set(id, decrypt(paket, this.anahtar().metin));
      } catch {
        /* maskeli metin kalır */
      }
    }
    return out;
  }

  /** Görünür, eşik üstü metin sorularının yorumları (opak kimlikle). */
  private async gruplar(
    user: SessionUser,
    anketId: string,
    wave: string | null,
  ) {
    const b = await this.ctx.acikBaglam(user, anketId, wave);
    const dalgalar = b.secili.flatMap((x) => x.dalgalar);
    const [sorular, yorumlar] = await Promise.all([
      this.repo.sorular(dalgalar),
      this.repo.yorumlar(dalgalar, b.k),
    ]);
    const anahtar = this.anahtar().kimlik;
    const gruplar = yorumGruplari(sorular, yorumlar, b.gosterimEsigi).map(
      (g) => ({
        ...g,
        ys: g.ys.map((y) => ({
          ...y,
          opak: opakKimlik(anahtar, b.anket.id, y.id),
        })),
      }),
    );
    return { b, gruplar };
  }

  async list(
    user: SessionUser,
    anketId: string,
    q: CommentQueryDto,
    ip: string | null,
  ) {
    const { b, gruplar } = await this.gruplar(user, anketId, q.wave ?? null);
    const kapi = {
      izin: HAM_IZNI,
      action: 'report.rawCommentsExported' as const,
      anketId: b.anket.id,
      justification: q.justification,
      ip,
    };
    const ham = q.raw === '1';
    const gerekce = ham
      ? await this.kapi.gec(user, b.izin(HAM_IZNI), kapi)
      : null;

    const grup = gruplar.find((g) => g.q.id === q.questionId) ?? gruplar[0];
    const sorts = b.anonim ? ['random'] : ['random', 'newest'];
    const sort = q.sort && sorts.includes(q.sort) ? q.sort : 'random';
    const acik =
      ham && grup ? await this.hamlar(grup.ys.map((y) => y.id)) : null;

    let items = (grup?.ys ?? []).map((y) => ({
      ...y,
      shown: acik?.get(y.id) ?? y.text,
    }));
    items = ara(items, q.q ?? '', (x) => x.shown);
    const tohum = Math.max(0, ...items.map((x) => x.releaseNo ?? 0));
    items = sort === 'newest' ? enYeni(items) : karistir(items, tohum);
    const sayfa = q.page ?? 1;

    if (gerekce !== null) {
      await this.kapi.kaydet(user, kapi, gerekce, {
        questionId: grup?.q.id ?? null,
        count: items.length,
      });
    }
    return {
      questions: gruplar.map((g) => ({
        id: g.q.id,
        text: g.q.text,
        count: g.ys.length,
      })),
      questionId: grup?.q.id ?? null,
      compact: grup?.q.type === 'short_text',
      items: items.slice((sayfa - 1) * SAYFA, sayfa * SAYFA).map((x) => ({
        id: x.opak,
        text: x.shown,
        field: alanAdi(grup?.q, x.entities),
        masked: !ham && maskeliMi(x.entities),
      })),
      total: items.length,
      pageSize: SAYFA,
      sorts,
    };
  }

  /** Tek yorumun ham hâli. Kapı önce; bulunamayan yorum kayda yazılmaz. */
  async raw(
    user: SessionUser,
    anketId: string,
    yorumId: string,
    justification: string | undefined,
    ip: string | null,
  ): Promise<{ text: string }> {
    const { b, gruplar } = await this.gruplar(user, anketId, null);
    const kapi = {
      izin: HAM_IZNI,
      action: 'report.rawCommentOpened' as const,
      anketId: b.anket.id,
      justification,
      ip,
    };
    const gerekce = await this.kapi.gec(user, b.izin(HAM_IZNI), kapi);
    const bulunan = gruplar
      .flatMap((g) => g.ys.map((y) => ({ y, qid: g.q.id })))
      .find((x) => x.y.opak === yorumId);
    if (!bulunan) throw reportErrors.notFound();
    const metin = (await this.hamlar([bulunan.y.id])).get(bulunan.y.id);
    if (metin === undefined) throw reportErrors.notFound();
    await this.kapi.kaydet(user, kapi, gerekce, {
      comment: yorumId,
      questionId: bulunan.qid,
    });
    return { text: metin };
  }
}
