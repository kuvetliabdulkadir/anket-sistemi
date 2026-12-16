// Girişsiz, ilk tıklamada cihaza kilitlenen aksiyon özet linki (göç 077).
// İlk açılışta doğrudan açılır ve HttpOnly cihaz çerezi bırakır; link kopyalanıp başka cihazda
// açılmaya çalışılırsa sorumlunun e-postasına 6 haneli doğrulama kodu ister.
// Sorumlu sadece kendine ait bu aksiyonun özetini görür, durumunu güncelleyebilir ve not ekleyebilir.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { bindLinkTenant, runAsSystem } from '../../../db/tenant-context.js';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { squash } from '../../../common/text/text.js';
import { maskeliAdres } from '../../mail/services/mail-drivers.js';
import { MailService } from '../../mail/services/mail.service.js';
import { dogrulamaKoduPostasi } from '../lib/action-mail.js';
import { DURUMLAR, gecisHatasi, type AksiyonDurumu } from '../lib/action-rules.js';
import { ActionShareRepository, type PaylasimSatiri } from '../repositories/action-share.repository.js';
import { ActionsRepository, type AksiyonDetayi } from '../repositories/actions.repository.js';
import { ActionResponseService, type TekilCevapOzeti } from './action-response.service.js';

const LINK_GUN = 14;
const OTP_DK = 10;
const OTP_DENEME_SINIRI = 5;
const OTP_BEKLEME_MS = 60_000;

const sha256 = (s: string) => createHash('sha256').update(s).digest();

function esitMi(a: Buffer | null, b: Buffer): boolean {
  return !!a && a.length === b.length && timingSafeEqual(a, b);
}

export interface AcikAksiyonVerisi {
  id: string;
  title: string;
  description: string | null;
  state: AksiyonDurumu;
  priority: 'low' | 'medium' | 'high';
  dueOn: string | null;
  overdue: boolean;
  ownerName: string;
  unitName: string | null;
  surveyTitle: string | null;
  waveName: string | null;
  questionText: string | null;
  baseline: Record<string, unknown> | null;
  responseSummary: TekilCevapOzeti | null;
  createdAt: string;
  doneAt: string | null;
  updates: {
    id: string;
    author: string;
    note: string | null;
    changes: Record<string, [unknown, unknown]> | null;
    at: string;
  }[];
  canChangeState: boolean;
  canAddNote: boolean;
}

export type AcikAksiyonSonucu =
  | { status: 'ok'; action: AcikAksiyonVerisi; setDeviceCookie?: string }
  | { status: 'otp_required'; maskedEmail: string; actionTitle: string };

@Injectable()
export class ActionShareService {
  constructor(
    private readonly shareRepo: ActionShareRepository,
    private readonly actionsRepo: ActionsRepository,
    private readonly cevaplar: ActionResponseService,
    private readonly posta: MailService,
    private readonly audit: AuditService,
  ) {}

  /** Yeni paylaşım linki üretir, ham token döner (veritabanında yalnız SHA-256 hash'i durur). */
  async olustur(tenantId: string, actionId: string, ownerId: string): Promise<string> {
    const token = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + LINK_GUN * 24 * 60 * 60 * 1000);
    await this.shareRepo.olustur({
      tenantId,
      actionId,
      ownerId,
      tokenHash: sha256(token),
      expiresAt,
    });
    return token;
  }

  private async linkVeAksiyon(token: string): Promise<{ link: PaylasimSatiri; aksiyon: AksiyonDetayi & { tenant_id: string } }> {
    if (!token || token.length < 16 || token.length > 128) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'SHARE_LINK_INVALID');
    }
    const link = await runAsSystem(() => this.shareRepo.bul(sha256(token)));
    if (!link) throw new ApiError(HttpStatus.NOT_FOUND, 'SHARE_LINK_INVALID');
    bindLinkTenant(link.tenant_id);
    const aksiyon = await this.actionsRepo.detailById(link.action_id);
    if (!aksiyon || aksiyon.owner_id !== link.owner_id) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'SHARE_LINK_INVALID');
    }
    return { link, aksiyon };
  }

  private async paketle(d: AksiyonDetayi & { tenant_id: string }): Promise<AcikAksiyonVerisi> {
    const [notlar, ozet] = await Promise.all([
      this.actionsRepo.updates(d.id),
      this.cevaplar.ozet(d.source_invitation_id, d.contact_consent),
    ]);
    const aktif = d.state !== 'cancelled';
    return {
      id: d.id,
      title: d.title,
      description: d.description,
      state: d.state,
      priority: d.priority,
      dueOn: d.due_on,
      overdue: d.overdue,
      ownerName: d.owner_name,
      unitName: d.unit_name,
      surveyTitle: d.survey_title,
      waveName: d.wave_name,
      questionText: d.question_text,
      baseline: d.baseline,
      responseSummary: ozet,
      createdAt: d.created_at.toISOString(),
      doneAt: d.done_at?.toISOString() ?? null,
      updates: notlar.map((n) => ({
        id: n.id,
        author: n.author_name,
        note: n.note,
        changes: n.changes,
        at: n.created_at.toISOString(),
      })),
      canChangeState: aktif,
      canAddNote: aktif,
    };
  }

  private async yetkiliCihaz(token: string, deviceCookie: string | undefined) {
    const { link, aksiyon } = await this.linkVeAksiyon(token);
    if (!deviceCookie || !esitMi(link.claimed_device_hash, sha256(deviceCookie))) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'OTP_REQUIRED');
    }
    return { link, aksiyon };
  }

  /** Linki açar: ilk tıklamada cihaza bağlar, aynı cihazda direkt açar, başka cihazda OTP ister. */
  async ac(token: string, deviceCookie: string | undefined): Promise<AcikAksiyonSonucu> {
    const { link, aksiyon } = await this.linkVeAksiyon(token);

    if (!link.claimed_device_hash) {
      const yeniCihaz = randomBytes(24).toString('base64url');
      const baglandi = await this.shareRepo.cihazBagla(link.id, sha256(yeniCihaz));
      if (baglandi) {
        return { status: 'ok', action: await this.paketle(aksiyon), setDeviceCookie: yeniCihaz };
      }
      // Yarış durumunda başka biri az önce bağladıysa OTP'ye düş
    } else if (deviceCookie && esitMi(link.claimed_device_hash, sha256(deviceCookie))) {
      return { status: 'ok', action: await this.paketle(aksiyon) };
    }

    const alici = await this.actionsRepo.postaAlicisi(link.owner_id);
    return {
      status: 'otp_required',
      maskedEmail: alici?.email ? maskeliAdres(alici.email) : '***',
      actionTitle: aksiyon.title,
    };
  }

  /** Başka cihazdan açılış için sorumlunun e-postasına 6 haneli kod gönderir. */
  async otpIste(token: string): Promise<{ ok: true; maskedEmail: string; cooldown?: boolean }> {
    const { link, aksiyon } = await this.linkVeAksiyon(token);
    const alici = await this.actionsRepo.postaAlicisi(link.owner_id);
    if (!alici?.email) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'OWNER_EMAIL_MISSING');
    }
    const maskedEmail = maskeliAdres(alici.email);
    const ayrilan = await this.shareRepo.otpGonderiminiAyir(link.id, OTP_BEKLEME_MS);
    if (ayrilan === 'cooldown') {
      return { ok: true, maskedEmail, cooldown: true };
    }
    if (ayrilan === 'pending') {
      throw new ApiError(HttpStatus.CONFLICT, 'OTP_SEND_IN_PROGRESS');
    }
    const kod = String(randomInt(100000, 1000000));
    const otpHash = sha256(`action-otp:${link.id}:${kod}`);
    try {
      await this.posta.send({
        to: alici.email,
        tenantId: alici.tenantId,
        ...dogrulamaKoduPostasi({
          ad: alici.name.split(' ')[0] || alici.name,
          kurum: alici.kurum,
          baslik: aksiyon.title,
          kod,
        }),
      });
    } catch (hata) {
      await this.shareRepo.otpGonderiminiBirak(link.id, ayrilan);
      throw hata;
    }
    if (!(await this.shareRepo.otpGonderiminiTamamla(link.id, ayrilan, otpHash, OTP_DK))) {
      throw new ApiError(HttpStatus.CONFLICT, 'OTP_SEND_IN_PROGRESS');
    }
    return { ok: true, maskedEmail };
  }

  /** 6 haneli kodu doğrular, başarılıysa bu cihazı yetkilendirir. */
  async otpDogrula(token: string, code: string): Promise<{ status: 'ok'; action: AcikAksiyonVerisi; setDeviceCookie: string }> {
    const { link, aksiyon } = await this.linkVeAksiyon(token);
    const temiz = (code ?? '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(temiz)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'INVALID_OTP');
    }
    if (!link.otp_hash || !link.otp_expires_at || link.otp_expires_at.getTime() < Date.now()) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'OTP_EXPIRED');
    }
    if (link.otp_attempts >= OTP_DENEME_SINIRI) {
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'OTP_LOCKED');
    }
    const beklenen = sha256(`action-otp:${link.id}:${temiz}`);
    if (!esitMi(link.otp_hash, beklenen)) {
      await this.shareRepo.otpDenemeArtir(link.id);
      throw new ApiError(HttpStatus.BAD_REQUEST, 'INVALID_OTP');
    }
    const yeniCihaz = randomBytes(24).toString('base64url');
    const tuketildi = await this.shareRepo.otpTemizleVeBagla(
      link.id,
      beklenen,
      OTP_DENEME_SINIRI,
      sha256(yeniCihaz),
    );
    if (!tuketildi) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'OTP_EXPIRED');
    }
    return { status: 'ok', action: await this.paketle(aksiyon), setDeviceCookie: yeniCihaz };
  }

  /** Sorumlunun paylaşım linkinden durum güncellemesi (iptal hariç). */
  async durumGuncelle(
    token: string,
    deviceCookie: string | undefined,
    state: string,
    ip: string | null,
  ): Promise<AcikAksiyonVerisi> {
    const { aksiyon } = await this.yetkiliCihaz(token, deviceCookie);
    if (!DURUMLAR.includes(state as AksiyonDurumu) || state === 'cancelled') {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', { state: 'invalid' });
    }
    const hedef = state as AksiyonDurumu;
    if (hedef !== aksiyon.state) {
      const hata = gecisHatasi(aksiyon.state, hedef, 'owner');
      if (hata === 'forbidden') throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
      if (hata) throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', { state: hata });
      await this.actionsRepo.transaction(async (trx) => {
        await this.actionsRepo.setState(trx, aksiyon.id, hedef, null);
        await this.actionsRepo.addUpdate(trx, aksiyon.id, aksiyon.owner_id, null, {
          state: [aksiyon.state, hedef],
        });
        await this.audit.append(trx, {
          tenantId: aksiyon.tenant_id,
          actorId: aksiyon.owner_id,
          action: 'action.state',
          subjectType: 'action',
          subjectId: aksiyon.id,
          meta: { title: aksiyon.title, from: aksiyon.state, to: hedef, via: 'share_link' },
          ip,
        });
      });
    }
    const guncel = await this.actionsRepo.detailById(aksiyon.id);
    return this.paketle(guncel!);
  }

  /** Sorumlunun paylaşım linkinden not eklemesi. */
  async notEkle(
    token: string,
    deviceCookie: string | undefined,
    note: string,
  ): Promise<AcikAksiyonVerisi> {
    const { aksiyon } = await this.yetkiliCihaz(token, deviceCookie);
    if (aksiyon.state === 'cancelled') {
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    }
    const metin = squash(note ?? '');
    if (!metin || metin.length > 2000) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', { note: 'invalid' });
    }
    await this.actionsRepo.transaction(async (trx) => {
      await this.actionsRepo.addUpdate(trx, aksiyon.id, aksiyon.owner_id, metin, null);
      await this.actionsRepo.touch(trx, aksiyon.id);
    });
    const guncel = await this.actionsRepo.detailById(aksiyon.id);
    return this.paketle(guncel!);
  }
}
