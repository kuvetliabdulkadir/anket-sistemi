// Başka cihazda devam etme (devralma) — Faz 3 / 3.10a, plan K16. Sözleşme: fill.ts
// (requestTakeover, verifyTakeover).
//
// Yalnız "başka cihazda açık" durumundaki cihaz kod isteyebilir; gönderimde devralma kapalıysa
// hiç istenemez. Kod kişinin KAYITLI telefonuna gider (link değil). Doğrulanınca bu cihaz davetin
// tek etkin oturumu olur, kilit ona geçer; eski cihazın bir sonraki yenilemesi "taşındı" der.
//
// Hata kodları:
//   409 TAKEOVER_NOT_NEEDED   bu cihaz zaten yetkili      409 TAKEOVER_DISABLED  gönderimde kapalı
//   429 TAKEOVER_LIMIT        günlük (1) ya da toplam (3) kod hakkı doldu (fields.reason, next)
//   422 NO_PHONE              kayıtlı telefon yok          502 SMS_FAILED         SMS gönderilemedi
//   422 TAKEOVER_CODE_WRONG   yanlış kod (fields.remaining) 422 TAKEOVER_LOCKED   5 yanlış, kod öldü
//   422 TAKEOVER_CODE_EXPIRED kod yok ya da 5 dakika geçti
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { ApiError } from '../../../common/http/api-error.js';
import { loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { tokenHash } from '../../messaging/lib/invite-link.js';
import {
  SMS_DRIVER,
  SmsSendError,
  type SmsDriver,
} from '../../messaging/messaging.types.js';
import { InviteTokenService } from '../../messaging/services/invite-token.service.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import {
  KOD,
  kodEsit,
  kodHakki,
  kodMetni,
  kodOzeti,
  yeniKod,
} from '../lib/takeover-rules.js';
import { TakeoverRepository } from '../repositories/takeover.repository.js';
import { FillAuditService } from './fill-audit.service.js';
import { FillAuthService, fillErrors } from './fill-auth.service.js';

const hata = (s: HttpStatus, kod: string, f?: Record<string, string>) =>
  new ApiError(s, kod, f);

@Injectable()
export class FillTakeoverService {
  constructor(
    private readonly auth: FillAuthService,
    private readonly repo: TakeoverRepository,
    private readonly tokens: InviteTokenService,
    private readonly crypto: PeopleCryptoService,
    private readonly cfg: ConfigService,
    @Inject(SMS_DRIVER) private readonly driver: SmsDriver,
    private readonly denetim: FillAuditService,
  ) {}

  private anahtar?: Buffer;
  private kodAnahtari(): Buffer {
    this.anahtar ??= deriveKey(
      loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')),
      'otp-code',
    );
    return this.anahtar;
  }

  /** Yalnız "başka cihaz" kararında devralma anlamlı. */
  private async basaCihaz(token: string, cerez: unknown) {
    const c = await this.auth.cozumle(token, cerez);
    if (c.karar.tur === 'devam')
      throw hata(HttpStatus.CONFLICT, 'TAKEOVER_NOT_NEEDED');
    if (c.karar.tur !== 'baska_cihaz') throw fillErrors.invalid();
    if (!c.karar.devralmaVar)
      throw hata(HttpStatus.CONFLICT, 'TAKEOVER_DISABLED');
    return c;
  }

  async request(
    token: string,
    cerez: unknown,
    ip: string | null = null,
  ): Promise<void> {
    const { davet } = await this.basaCihaz(token, cerez);
    const hak = kodHakki(
      await this.repo.sentCodes(davet.invitation_id),
      new Date(),
    );
    if (!hak.ok) {
      throw hata(HttpStatus.TOO_MANY_REQUESTS, 'TAKEOVER_LIMIT', {
        reason: hak.sebep,
        ...(hak.sonraki ? { next: hak.sonraki.toISOString() } : {}),
      });
    }
    const tel = await this.repo.phoneOf(davet.invitation_id);
    if (!tel.phone_enc || !tel.phone_bidx)
      throw hata(HttpStatus.UNPROCESSABLE_ENTITY, 'NO_PHONE');

    const kod = yeniKod();
    await this.repo.saveCode(
      davet.invitation_id,
      kodOzeti(this.kodAnahtari(), davet.invitation_id, kod),
      new Date(Date.now() + KOD.gecerlilikMs),
    );
    const idemKey = `otp:${randomUUID()}`;
    let sonuc: { providerMsgId: string; segments: number } | { hata: string };
    try {
      sonuc = await this.driver.send({
        to: this.crypto.decryptPhone(tel.phone_enc),
        text: kodMetni(kod),
        ref: idemKey,
        tenantId: davet.tenant_id,
      });
    } catch (e) {
      sonuc = { hata: e instanceof SmsSendError ? e.reason : 'temporary' };
    }
    await this.repo.logOtp({
      invitationId: davet.invitation_id,
      toBidx: tel.phone_bidx,
      idemKey,
      sonuc,
    });
    if ('hata' in sonuc)
      throw hata(HttpStatus.BAD_GATEWAY, 'SMS_FAILED', { reason: sonuc.hata });
    await this.denetim.yaz(davet, 'fill.takeoverRequested', ip);
  }

  async verify(
    token: string,
    cerez: unknown,
    kod: string,
    ip: string | null = null,
  ): Promise<{ leaseId: string; yeniCerez?: string }> {
    const c = await this.basaCihaz(token, cerez);
    const id = c.davet.invitation_id;
    // Hak karşılaştırmadan önce ayrılır (eşzamanlı istekler 5 hakkı aşamasın)
    const satir = await this.repo.reserveAttempt(id, KOD.denemeHakki);
    if (!satir) {
      const durum = await this.repo.getCode(id);
      throw durum && durum.attempts >= KOD.denemeHakki
        ? hata(HttpStatus.UNPROCESSABLE_ENTITY, 'TAKEOVER_LOCKED')
        : hata(HttpStatus.UNPROCESSABLE_ENTITY, 'TAKEOVER_CODE_EXPIRED');
    }
    if (
      !/^\d{6}$/.test(kod) ||
      !kodEsit(satir.code_hash, kodOzeti(this.kodAnahtari(), id, kod))
    ) {
      const kalan = await this.repo.wrongAttempt(
        id,
        satir.attempts,
        KOD.denemeHakki,
      );
      await this.denetim.yaz(c.davet, 'fill.takeoverFailed', ip, {
        result: 'denied',
        remaining: kalan,
      });
      throw kalan === 0
        ? hata(HttpStatus.UNPROCESSABLE_ENTITY, 'TAKEOVER_LOCKED')
        : hata(HttpStatus.UNPROCESSABLE_ENTITY, 'TAKEOVER_CODE_WRONG', {
            remaining: String(kalan),
          });
    }

    // Cihazda çerez varsa (başka anketten) aynısı; yoksa yeni.
    const gizli = c.cerez ?? randomBytes(32).toString('base64url');
    const leaseId = await this.repo.takeover({
      invitationId: id,
      spentSessionId: c.harcanmis?.id ?? null,
      fresh: c.harcanmis
        ? null
        : {
            ver: c.davet.token_ver,
            spentHash: c.ozet,
            nextHash: this.tokens.token(id, c.davet.token_ver + 1).hash,
          },
      secretHash: tokenHash(gizli),
    });
    await this.denetim.yaz(c.davet, 'fill.takeoverDone', ip);
    return { leaseId, yeniCerez: c.cerez ? undefined : gizli };
  }
}
