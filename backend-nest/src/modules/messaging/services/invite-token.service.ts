// Davet linkinin anahtarı ve adresi tek yerde. Gönderim (SMS'e link koyar) ve doldurma
// (linki doğrular) aynı servisi kullanır. Anahtar APP_ENCRYPTION_KEY'den türetilir.
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { fillLink, inviteToken, tokenHash } from '../lib/invite-link.js';

@Injectable()
export class InviteTokenService {
  constructor(private readonly cfg: ConfigService) {}

  private anahtar?: Buffer;

  private key(): Buffer {
    this.anahtar ??= deriveKey(
      loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')),
      'invite-token',
    );
    return this.anahtar;
  }

  /** Davetin bu sürümdeki token'ı ve veritabanına yazılacak özeti. */
  token(davetId: string, surum: number): { token: string; hash: Buffer } {
    const token = inviteToken(this.key(), davetId, surum);
    return { token, hash: tokenHash(token) };
  }

  /** SMS'e konan tam link. */
  link(token: string): string {
    return fillLink(
      this.cfg.get<string>('FILL_URL') || 'http://localhost:5174',
      token,
    );
  }
}
