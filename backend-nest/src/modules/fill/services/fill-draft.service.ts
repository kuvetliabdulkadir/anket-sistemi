// Yarım cevabın şifreli saklanması (Faz 3 / 3.9c, plan K13). Sözleşme: fill.ts (saveDraft) ve
// GET /f/:token yanıtındaki `draft`.
//
// Anahtar: davet başına rastgele 32 bayt; kendisi ana anahtardan türetilen 'draft-key' ile şifreli
// olarak invitations.draft_key_enc'te durur. Token'dan türetilmez (token ilk açılışta harcanıyor).
// Taslak gönderimden sonra silinir; süresi gönderimin son günüyle biter.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { ApiError } from '../../../common/http/api-error.js';
import { decrypt, encrypt, loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { FillRepository } from '../repositories/fill.repository.js';
import { FillAuthService } from './fill-auth.service.js';

/** Taslak gövdesinin üst sınırı (bayt): çok uzun metinle veritabanı şişirilmesin. */
const EN_BUYUK_TASLAK = 200_000;

export interface Taslak {
  answers: Record<string, unknown>;
  other: Record<string, string>;
  position: number;
}

@Injectable()
export class FillDraftService {
  constructor(
    private readonly auth: FillAuthService,
    private readonly repo: FillRepository,
    private readonly cfg: ConfigService,
  ) {}

  private anaAnahtar?: Buffer;
  private sarmaAnahtari(): Buffer {
    this.anaAnahtar ??= deriveKey(
      loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')),
      'draft-key',
    );
    return this.anaAnahtar;
  }

  /** Davetin taslak anahtarı; yoksa üretilip yazılır (aynı anda iki istekte ilki kazanır). */
  private async davetAnahtari(invitationId: string): Promise<Buffer> {
    const sarili = await this.repo.draftKey(invitationId);
    if (sarili)
      return Buffer.from(decrypt(sarili, this.sarmaAnahtari()), 'base64');
    const yeni = randomBytes(32);
    const kazanan = await this.repo.setDraftKeyIfEmpty(
      invitationId,
      encrypt(yeni.toString('base64'), this.sarmaAnahtari()),
    );
    return Buffer.from(decrypt(kazanan, this.sarmaAnahtari()), 'base64');
  }

  async save(token: string, cerez: unknown, t: Taslak): Promise<void> {
    const { davet } = await this.auth.yetki(token, cerez);
    const duz = JSON.stringify({
      answers: t.answers,
      other: t.other,
      position: t.position,
    });
    if (Buffer.byteLength(duz) > EN_BUYUK_TASLAK) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
        draft: 'tooLarge',
      });
    }
    const anahtar = await this.davetAnahtari(davet.invitation_id);
    const cevapSayisi = Object.values(t.answers).filter(
      (v) => v !== null && v !== '' && v !== undefined,
    ).length;
    await this.repo.saveDraft({
      invitationId: davet.invitation_id,
      versionId: davet.version_id,
      ct: encrypt(duz, anahtar),
      answered: Math.min(cevapSayisi, 32767),
      expiresAt: davet.closes_at ?? new Date(Date.now() + 30 * 86_400_000),
    });
  }

  /** GET /f/:token için: varsa çözülmüş taslak. Çözülemezse (anahtar silinmiş) taslak yok sayılır. */
  async read(
    invitationId: string,
    versionId: string,
  ): Promise<Taslak | undefined> {
    const satir = await this.repo.getDraft(invitationId);
    if (!satir || satir.version_id !== versionId) return undefined;
    try {
      const anahtar = await this.davetAnahtari(invitationId);
      return JSON.parse(decrypt(satir.answers_ct, anahtar)) as Taslak;
    } catch {
      return undefined;
    }
  }
}
