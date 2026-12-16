import { ApiError } from '../../../common/http/api-error.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { FillAuthService } from './fill-auth.service.js';
import { FillRepository } from '../repositories/fill.repository.js';
import { cleanPhoto } from '../lib/photo.js';

@Injectable()
export class PhotoService {
  private active = 0;
  constructor(
    private readonly auth: FillAuthService,
    private readonly repo: FillRepository,
  ) {}

  private async resolve(token: string, cookie: unknown, key: string) {
    const { davet } = await this.auth.yetki(token, cookie);
    const question = (await this.repo.questionMap(davet.version_id)).find(
      (q) => q.client_id === key && q.type === 'photo',
    );
    if (!question) throw new ApiError(400, 'PHOTO_QUESTION_INVALID');
    return { davet, question };
  }

  async thumb(token: string, cookie: unknown, key: string, id: string) {
    const { davet, question } = await this.resolve(token, cookie, key);
    const thumb = await this.repo.pendingThumb(davet.invitation_id, question.id, id);
    if (!thumb) throw new NotFoundException();
    return thumb;
  }

  async discard(token: string, cookie: unknown, key: string, id: string) {
    const { davet, question } = await this.resolve(token, cookie, key);
    await this.repo.discardPhoto(davet.invitation_id, question.id, id);
  }

  async upload(token: string, cookie: unknown, key: string, file?: Buffer) {
    if (!file) throw new ApiError(400, 'PHOTO_INVALID');
    const { davet, question } = await this.resolve(token, cookie, key);
    if (this.active >= 2) throw new ApiError(429, 'PHOTO_BUSY');
    this.active++;
    try {
      const photo = await cleanPhoto(file);
      return await this.repo.savePhoto(davet.tenant_id, davet.invitation_id, question.id, photo);
    } finally {
      this.active--;
    }
  }
}
