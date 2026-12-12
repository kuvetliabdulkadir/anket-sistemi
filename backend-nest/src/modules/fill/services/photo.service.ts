import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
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

  async upload(token: string, cookie: unknown, key: string, file?: Buffer) {
    if (!file) throw new BadRequestException();
    const { davet } = await this.auth.yetki(token, cookie);
    const question = (await this.repo.questionMap(davet.version_id)).find(
      (q) => q.client_id === key && q.type === 'photo',
    );
    if (!question) throw new BadRequestException();
    if (this.active >= 2) throw new HttpException('Busy', 429);
    this.active++;
    try {
      const photo = await cleanPhoto(file);
      return await this.repo.savePhoto(davet.tenant_id, davet.invitation_id, question.id, photo);
    } finally {
      this.active--;
    }
  }
}
