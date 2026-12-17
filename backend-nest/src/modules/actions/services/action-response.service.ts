// Tekil aksiyon cevap özeti: yalnız aksiyonu tetikleyen tek müşterinin puanları, dolu yorumları
// ve iletişim tercihi. İsimli ankette ad her zaman gösterilir; telefon/e-posta YALNIZ iletişim = 'yes' ise çözülür.
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decrypt, loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import { ActionsRepository } from '../repositories/actions.repository.js';

export interface CevapPuani {
  question: string;
  type: string;
  raw: number;
  max: number;
  reverse: boolean;
  /** 0–10 ölçeğinde normalize edilmiş puan (yüksek = olumlu) */
  score10: number;
}

export interface CevapYorumu {
  question: string;
  text: string;
}

export interface TekilCevapOzeti {
  respondentName: string;
  phone: string | null;
  email: string | null;
  contactConsent: 'yes' | 'no' | null;
  submittedAt: string;
  scores: CevapPuani[];
  comments: CevapYorumu[];
}

function puanNormalize(type: string, raw: number, reverse: boolean, points: number | null): { max: number; score10: number } | null {
  if (type === 'nps') return { max: 10, score10: raw };
  if (type === 'scale5' || type === 'star' || type === 'matrix') {
    const s = reverse ? 6 - raw : raw;
    return { max: 5, score10: Math.round(s * 2 * 10) / 10 };
  }
  if (type === 'semantic_diff') {
    const max = points && points >= 2 ? points : 5;
    const s = 1 + ((raw - 1) * 4) / (max - 1);
    const cevrilmis = reverse ? 6 - s : s;
    return { max, score10: Math.round(cevrilmis * 2 * 10) / 10 };
  }
  return null;
}

@Injectable()
export class ActionResponseService {
  private yorumAnahtari?: Buffer;

  constructor(
    private readonly repo: ActionsRepository,
    private readonly crypto: PeopleCryptoService,
    private readonly cfg: ConfigService,
  ) {}

  /** Yorumun asıl metni (doldurmadaki 'comment-text' anahtarıyla); yoksa ya da çözülemezse null. */
  private yorumCoz(ct: Buffer | null | undefined): string | null {
    if (!ct) return null;
    try {
      this.yorumAnahtari ??= deriveKey(loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')), 'comment-text');
      return decrypt(ct, this.yorumAnahtari);
    } catch {
      return null;
    }
  }

  async ozet(
    sourceInvitationId: string | null,
    storedConsent: 'yes' | 'no' | null,
  ): Promise<TekilCevapOzeti | null> {
    if (!sourceInvitationId) return null;
    const veri = await this.repo.tekilCevap(sourceInvitationId);
    if (!veri) return null;
    const { kisi, satirlar } = veri;
    const consent: 'yes' | 'no' | null = storedConsent ?? (kisi.has_follow_up ? 'yes' : null);

    let phone: string | null = null;
    let email: string | null = null;
    if (consent === 'yes') {
      if (kisi.phone_enc) {
        try {
          phone = this.crypto.decryptPhone(kisi.phone_enc);
        } catch {
          phone = null;
        }
      }
      email = this.crypto.decryptEmail(kisi.email_enc);
    }

    const scores: CevapPuani[] = [];
    const comments: CevapYorumu[] = [];
    for (const s of satirlar) {
      const label = s.row_label ? `${s.question_text} — ${s.row_label}` : s.question_text;
      if (s.value_num !== null) {
        const norm = puanNormalize(s.type, s.value_num, s.reverse, s.points);
        if (norm) {
          scores.push({
            question: label,
            type: s.type,
            raw: s.value_num,
            max: norm.max,
            reverse: s.reverse,
            score10: norm.score10,
          });
        }
      }
      if (s.comment_text && s.comment_text.trim()) {
        // K9: iletişim = evet iken ad/telefon/e-posta zaten açık; yorumdaki adı gizlemek anlamsız.
        // Çözülemezse maskeli metin kalır.
        const asil = consent === 'yes' ? this.yorumCoz(s.comment_ct) : null;
        comments.push({ question: label, text: (asil ?? s.comment_text).trim() });
      }
    }

    return {
      respondentName: `${kisi.first_name} ${kisi.last_name}`.trim(),
      phone,
      email,
      contactConsent: consent,
      submittedAt: kisi.submitted_at,
      scores,
      comments,
    };
  }
}
