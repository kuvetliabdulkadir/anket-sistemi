// Soru bankasının kuralları (2.10). Sözleşme: frontend/packages/api/src/surveys.ts (libraryApi).
//
// Görünürlük: kurumsal (onaylı) sorular + kişinin kendi kaydettikleri; başkasınınki görünmez.
// Kurallar:
//   1. Kaydetmek survey.create ister (controller'da @RequirePermission).
//   2. Sorunun yapısı taslak kaydıyla aynı kurallarla denetlenir (survey-validate); metni boş olamaz.
//   3. Koşul mantığı (logic) saklanmaz: anketteki başka sorulara bağlı, bankada anlamsız.
//   4. Kişi aynı tip ve metinde soruyu ikinci kez kaydederse yeni kayıt açılmaz, mevcut döner.
//   5. Bankaya kaydetme işlem günlüğüne yazılmaz (taslak kaydı gibi; kişisel çalışma alanı).
//   Kurumsal yapma ucu yok: kurumsal banka hazır içerikle birlikte en sona bırakıldı.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { LibraryCreateDto } from '../dto/library.dto.js';
import {
  LibraryRepository,
  type LibraryRow,
} from '../repositories/library.repository.js';
import { yapiHatasi } from '../lib/survey-validate.js';

/** Tek sorunun JSON hâli en çok bu kadar olabilir. */
const EN_BUYUK_SORU = 64 * 1024;

const libraryErrors = {
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
};

/** Sözleşmedeki LibraryItem. */
export interface LibraryItem {
  id: string;
  question: Record<string, unknown>;
  scope: 'corporate' | 'mine';
}

@Injectable()
export class LibraryService {
  constructor(private readonly repo: LibraryRepository) {}

  async list(user: SessionUser): Promise<LibraryItem[]> {
    return (await this.repo.list(user.tenantId, user.userId)).map(ogeOf);
  }

  /** Yeni ise ilk değer true (201), zaten bankadaysa false (200). */
  async create(
    user: SessionUser,
    dto: LibraryCreateDto,
  ): Promise<[boolean, LibraryItem]> {
    const { logic: _logic, ...question } = dto.question;
    const bozukYer = yapiHatasi([
      { id: 'b', title: '', questions: [question] },
    ]);
    if (bozukYer)
      throw libraryErrors.validation({
        question: bozukYer.replace('sections[0].questions[0]', 'question'),
      });
    const text = squash(question['text'] as string);
    if (!text) throw libraryErrors.validation({ question: 'question.text' });
    if (JSON.stringify(question).length > EN_BUYUK_SORU)
      throw libraryErrors.validation({ question: 'tooLarge' });
    const type = question['type'] as string;

    const ayni = await this.repo.same(user.tenantId, user.userId, type, text);
    if (ayni) return [false, ogeOf(ayni)];

    const payload = { ...question, text };
    const id = await this.repo.insert({
      tenantId: user.tenantId,
      userId: user.userId,
      type,
      text,
      payload,
    });
    return [true, { id, scope: 'mine', question: payload }];
  }
}

const ogeOf = (r: LibraryRow): LibraryItem => ({
  id: r.id,
  question: r.payload,
  scope: r.corporate ? 'corporate' : 'mine',
});
