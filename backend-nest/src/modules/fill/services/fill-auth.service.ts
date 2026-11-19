// Doldurma uçlarının ortak yetki kontrolü (Faz 3 / 3.9b): GET /f/:token dışındaki her uç
// (kilit, taslak, gönder) bundan geçer. İstek ancak linkteki token + bu cihazın çerezi bir ETKİN
// oturumda birleşiyorsa ve davet hâlâ doldurulabilirse geçer. Önce GET ile açılmış olmalı.
//
// Hata kodları (doldurma uygulaması bunlara göre ekran seçer):
//   404 LINK_INVALID          tanınmayan link
//   409 LOCKED_ELSEWHERE      başka cihazın linki (ya da devralındı)
//   410 INVITATION_COMPLETED  zaten doldurulmuş
//   410 INVITATION_EXPIRED    süresi dolmuş / durdurulmuş / henüz başlamamış
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import { tokenHash } from '../../messaging/lib/invite-link.js';
import { linkDurumu } from '../lib/fill-view.js';
import { linkKarari } from '../lib/link-decision.js';
import {
  FillRepository,
  type DavetSatiri,
} from '../repositories/fill.repository.js';

const TOKEN_BICIMI = /^[A-Za-z0-9_-]{8,64}$/;
const CEREZ_BICIMI = /^[A-Za-z0-9_-]{43}$/;

export const fillErrors = {
  invalid: () => new ApiError(HttpStatus.NOT_FOUND, 'LINK_INVALID'),
  elsewhere: () => new ApiError(HttpStatus.CONFLICT, 'LOCKED_ELSEWHERE'),
  completed: () => new ApiError(HttpStatus.GONE, 'INVITATION_COMPLETED'),
  expired: () => new ApiError(HttpStatus.GONE, 'INVITATION_EXPIRED'),
};

export interface Yetkili {
  davet: DavetSatiri;
  oturumId: string;
}

@Injectable()
export class FillAuthService {
  constructor(private readonly repo: FillRepository) {}

  async yetki(token: string, hamCerez: unknown): Promise<Yetkili> {
    const c = await this.cozumle(token, hamCerez);
    // Yalnız "devam" yetkili: taze token önce GET ile bu cihaza bağlanmış olmalı.
    if (c.karar.tur !== 'devam')
      throw c.karar.tur === 'gecersiz'
        ? fillErrors.invalid()
        : fillErrors.elsewhere();
    return { davet: c.davet, oturumId: c.karar.oturumId };
  }

  /**
   * Linki çözer ve davetin durumunu denetler (geçersiz / doldurulmuş / bitmiş → hata), cihaz
   * kararını verir ama yetki ŞARTI koymaz. Devralma (3.10) "başka cihaz" kararına ihtiyaç duyar.
   */
  async cozumle(token: string, hamCerez: unknown) {
    if (!TOKEN_BICIMI.test(token)) throw fillErrors.invalid();
    const cerez =
      typeof hamCerez === 'string' && CEREZ_BICIMI.test(hamCerez)
        ? hamCerez
        : null;
    const ozet = tokenHash(token);
    const harcanmis = await this.repo.sessionByToken(ozet);
    const davet = harcanmis
      ? await this.repo.byInvitation(harcanmis.invitationId)
      : await this.repo.byFreshToken(ozet);
    if (!davet) throw fillErrors.invalid();

    const durum = linkDurumu(
      {
        waveState: davet.wave_state,
        opensAt: davet.opens_at,
        closesAt: davet.closes_at,
        progress: davet.progress_state,
      },
      new Date(),
    );
    if (durum.status === 'completed') throw fillErrors.completed();
    if (durum.status === 'invalid') throw fillErrors.invalid();
    if (durum.status !== 'ok') throw fillErrors.expired();

    const karar = linkKarari({
      harcanmisOturum: harcanmis,
      tazeDavet: !harcanmis,
      etkinOturumlar: await this.repo.sessionsOf(davet.invitation_id),
      cerezOzeti: cerez ? tokenHash(cerez) : null,
      devralmaAcik: davet.takeover_policy === 'otp',
    });
    return { davet, harcanmis, karar, cerez, ozet };
  }

  /** Token'ın (taze ya da harcanmış) ait olduğu kurum; yetki DENETLEMEZ (yalnız tekrar kontrolü için). */
  async kiraci(token: string): Promise<string | null> {
    if (!TOKEN_BICIMI.test(token)) return null;
    const ozet = tokenHash(token);
    const harcanmis = await this.repo.sessionByToken(ozet);
    const davet = harcanmis
      ? await this.repo.byInvitation(harcanmis.invitationId)
      : await this.repo.byFreshToken(ozet);
    return davet?.tenant_id ?? null;
  }
}
