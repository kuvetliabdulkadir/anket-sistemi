// Sihirbaz taslakları: yarım kalan sihirbaz durumunu saklar ve geri verir.
// Taslak yalnız sahibine görünür. Uçlar: POST /waves/drafts, GET /waves/drafts/:id (WizardController).
import { Injectable } from '@nestjs/common';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { DraftBodyDto } from '../dto/wave.dto.js';
import { ayar, hatalar } from '../lib/wizard-errors.js';
import { WavesRepository } from '../repositories/waves.repository.js';

@Injectable()
export class WizardDraftService {
  constructor(private readonly repo: WavesRepository) {}

  /** Yeni taslak açar (created: true) ya da var olanı günceller (created: false). */
  async saveDraft(
    user: SessionUser,
    b: DraftBodyDto,
  ): Promise<{ id: string; created: boolean }> {
    const surveyId =
      typeof b.state.surveyId === 'string' ? b.state.surveyId : null;
    const [anket] = surveyId
      ? await this.repo.ownSurveys(user.tenantId, user.userId, surveyId)
      : [];
    if (!anket) throw hatalar.validation({ surveyId: 'required' });
    if (JSON.stringify(b.state).length > 200_000)
      throw hatalar.validation({ state: 'tooLarge' });
    const ad =
      (typeof b.state.name === 'string' && b.state.name.trim()) || anket.title;
    if (
      b.id &&
      (await this.repo.updateDraft(user.tenantId, user.userId, b.id, {
        surveyId: anket.id,
        name: ad,
        state: b.state,
      }))
    ) {
      return { id: b.id, created: false };
    }
    const privacy = ayar(anket).privacy === 'named' ? 'named' : 'anonymous';
    const id = await this.repo.insertDraft(user.tenantId, user.userId, {
      surveyId: anket.id,
      name: ad,
      privacy,
      state: b.state,
    });
    return { id, created: true };
  }

  async getDraft(
    user: SessionUser,
    id: string,
  ): Promise<{ id: string; state: unknown }> {
    const d = await this.repo.getDraft(user.tenantId, user.userId, id);
    if (!d) throw hatalar.waveNotFound();
    return d;
  }
}
