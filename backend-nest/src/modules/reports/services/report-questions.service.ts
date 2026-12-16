// Sorular sekmesi (Faz 4 / 4.4): soru kartları ve "Diğer" metinleri. Kilitliyken 409.
import { ForbiddenException, Injectable } from '@nestjs/common';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { soruBirlestir } from '../lib/question-meta.js';
import { soruSonuclari } from '../lib/question-results.js';
import { ReportQuestionsRepository } from '../repositories/report-questions.repository.js';
import { ReportContextService } from './report-context.service.js';

const SORU_KIMLIGI = /^[\w-]{1,64}$/;

@Injectable()
export class ReportQuestionsService {
  constructor(
    private readonly ctx: ReportContextService,
    private readonly repo: ReportQuestionsRepository,
  ) {}

  async questions(user: SessionUser, anketId: string, wave: string | null) {
    const b = await this.ctx.acikBaglam(user, anketId, wave);
    const dalgalar = b.secili.flatMap((x) => x.dalgalar);
    const [satirlar, parcalar, sayilar] = await Promise.all([
      this.repo.sorular(dalgalar),
      this.repo.parcalar(dalgalar, b.k),
      this.repo.surumSayilari(dalgalar, b.k),
    ]);
    // Hiçbir cevabı henüz sayılmayan kart gerçek (eşik altı) sayısıyla "yetersiz" görünür
    const tumCevaplayan = b.k.cevap
      ? await this.repo.cevaplayanlar(dalgalar, b.k)
      : new Map<string, number>();
    return {
      items: soruSonuclari(
        soruBirlestir(satirlar),
        parcalar,
        sayilar,
        b.gosterimEsigi,
        tumCevaplayan,
      ),
    };
  }

  async download(user:SessionUser, survey:string,key:string,wave:string|null,ip:string|null, photoId?:string){
    const context = await this.ctx.acikBaglam(user,survey,wave);
    if (!context.izin('report.view')) throw new ForbiddenException();
    const rows = await this.repo.photos(context.secili.flatMap(x=>x.dalgalar),context.k,key,context.gosterimEsigi);
    if (photoId !== undefined && !rows.some(row=>row.id===photoId)) throw new ForbiddenException();
    await this.repo.recordDownload(user.tenantId,user.userId,context.anket.id,key,photoId ? 1 : rows.length,ip,photoId);
    return photoId ? [photoId] : rows.map(row=>row.id);
  }

  async photos(user:SessionUser, survey:string, key:string, wave:string|null, id?:string, small=false) {
    const context = await this.ctx.acikBaglam(user,survey,wave);
    return this.repo.photos(context.secili.flatMap(x=>x.dalgalar),context.k,key,context.gosterimEsigi,id,small);
  }

  /** Maskeli ve alfabetik sıralanan “Diğer” metinleri. */
  async other(
    user: SessionUser,
    anketId: string,
    soruId: string,
    wave: string | null,
  ) {
    const b = await this.ctx.acikBaglam(user, anketId, wave);
    if (!SORU_KIMLIGI.test(soruId)) return { items: [] };
    const { cevaplayan, metinler } = await this.repo.diger(
      b.secili.flatMap((x) => x.dalgalar),
      b.k,
      soruId,
    );
    if (cevaplayan < b.gosterimEsigi) return { items: [] };
    return { items: metinler.sort((x, y) => x.localeCompare(y, 'tr')) };
  }
}
