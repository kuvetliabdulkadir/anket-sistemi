// Her rapor ucunun ortak başlangıcı (Faz 4 / 4.4): erişim (yoksa 404) → bekleyen partiler
// dağıtılır (elle kapatılan anket zamanlayıcıyı beklemesin) → kaynaklar → seçim → eşik ve kilit.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import {
  esikUygulanir,
  raporEsigi,
  raporKilitli,
} from '../lib/privacy-rules.js';
import {
  cevapSinirlari,
  kaynaklar,
  seciciAcik,
  secim,
  sinirla,
  type Kaynak,
} from '../lib/report-sources.js';
import {
  ReportSummaryRepository,
  type AnketBasligi,
  type KapsamKosulu,
} from '../repositories/report-summary.repository.js';
import { raporKimi } from '../lib/report-access.js';
import { ReleaseService } from './release.service.js';

export const reportErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'REPORT_NOT_FOUND'),
  locked: () => new ApiError(HttpStatus.CONFLICT, 'REPORT_LOCKED'),
};

export interface RaporBaglami {
  anket: AnketBasligi;
  k: KapsamKosulu;
  ks: Kaynak[];
  secili: Kaynak[];
  waveId: string | null;
  /** seçici açık mı (anonimde her kaynak eşik üstündeyse) */
  acik: boolean;
  anonim: boolean;
  /** seçili kaynakların eşiği (kilit hesabı) */
  esik: number;
  /** sonuçlarda gizleme eşiği: isimlide kişi dökümü izni varsa 0 (K5) */
  gosterimEsigi: number;
  gorunur: number;
  locked: boolean;
  izin: (p: string) => boolean;
  /**
   * Parti sınırının sebebi (O5 kapsam, O12 gönderim); null = sınır yok. Sınır varken
   * "kaç cevap sonra yenilenir" bu izleyici için kesin değil.
   */
  sinirli: 'kapsam' | 'gonderim' | null;
  /** seçili kaynakların toplamı */
  top: (f: (x: Kaynak) => number) => number;
}

@Injectable()
export class ReportContextService {
  constructor(
    private readonly perms: PermissionsService,
    private readonly repo: ReportSummaryRepository,
    private readonly release: ReleaseService,
  ) {}

  async baglam(
    user: SessionUser,
    anketId: string,
    istenen: string | null,
    /** true: reddedilen erişim kayda yazılmaz (aksiyon puanı gibi dolaylı okumalar) */
    sessiz = false,
  ): Promise<RaporBaglami> {
    if (!/^\d{1,18}$/.test(anketId)) throw reportErrors.notFound();
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kim = raporKimi(user);
    const anket = await this.repo.access(
      user.tenantId,
      anketId,
      kim,
      yetki.scope,
    );
    if (!anket) {
      // Özel erişimli ankete listede olmayanın denemesi kayda geçer; yanıt yine "yok" (404)
      if (!kim.sistem && !sessiz)
        await this.repo.recordDenied(user.tenantId, user.userId, anketId);
      throw reportErrors.notFound();
    }
    await this.release.release(anketId);

    const k: KapsamKosulu = {
      tumu: anket.sahip || yetki.scope.unlimited,
      scope: yetki.scope,
    };
    let ks = kaynaklar(await this.repo.waves(anketId, k));
    if (!ks.length) throw reportErrors.notFound();

    const izin = (p: string) => yetki.permissions.includes(p);
    const anonim = anket.privacy !== 'named';
    // Parti sınırı: partiler anket geneli ≥ eşik; ama kapsamlı izleyiciye (O5) ya da bir gönderime
    // (O12) bir partiden tek cevap düşebilir. Kaynak başına yeni cevaplar eşiğe ulaşınca görünür.
    // Sahip / kurum geneli: tek kaynakta partiler zaten ≥ eşik; kapanınca hepsi görünür (19 Kasım).
    const kapali = ['closed', 'archived'].includes(anket.state);
    const sinirli = !anonim
      ? null
      : !k.tumu
        ? ('kapsam' as const)
        : ks.length > 1 && !kapali
          ? ('gonderim' as const)
          : null;
    if (sinirli) {
      const s = sinirla(
        ks,
        await this.repo.partiSayilari(anketId, k),
        raporEsigi(ks.flatMap((x) => x.minGroups)),
      );
      ks = s.ks;
      k.sinir = s.sinir;
    }
    const acik = seciciAcik(ks, anonim);
    const { secili, waveId } = secim(ks, istenen, acik);
    const top = (f: (x: Kaynak) => number) =>
      secili.reduce((n, x) => n + f(x), 0);
    const esik = raporEsigi(secili.flatMap((x) => x.minGroups));
    const gorunur = top((x) => x.gorunur);
    const gosterimEsigi = esikUygulanir({
      anonim,
      kisiDokumuIzni: izin('report.respondentList'),
    })
      ? esik
      : 0;
    // Soru başına cevap sınırı (güvenlik O15): isteğe bağlı soruda yeni cevaplayanlar eşiğe ulaşınca
    // sayılır; kapanmış ankette yalnız durağan kural. Yalnız anonim ankette (isimli kapsam dışı:
    // anonimlik vaadi yok, eski davranış). Eşik seçimden bağımsız (kaynak sınırı her görünümde
    // aynı kalsın): anketin en sıkı eşiği.
    if (anonim && gosterimEsigi > 0) {
      const { yanitlar, cevaplar } = await this.repo.cevapSayilari(
        ks.flatMap((x) => x.dalgalar),
        k,
      );
      k.cevap = cevapSinirlari(
        ks,
        yanitlar,
        cevaplar,
        raporEsigi(ks.flatMap((x) => x.minGroups)),
        !kapali,
      );
    }

    return {
      anket,
      k,
      ks,
      secili,
      waveId,
      acik,
      anonim,
      esik,
      gosterimEsigi,
      gorunur,
      locked: raporKilitli({ anonim, gorunur, esik }),
      sinirli,
      izin,
      top,
    };
  }

  /** Sonuç döndüren uçlar için: kilitliyse 409 (K16). */
  async acikBaglam(
    user: SessionUser,
    anketId: string,
    istenen: string | null,
    sessiz = false,
  ): Promise<RaporBaglami> {
    const b = await this.baglam(user, anketId, istenen, sessiz);
    if (b.locked) throw reportErrors.locked();
    return b;
  }
}
