// Fotoğraf sorusuna geçici yükleme: fotoğraf (WebP'ye çevrilir) ve belge (PDF, Word, Excel, CSV).
// Hangisinin kabul edildiği sorunun ayarındadır (settings.accept; yoksa yalnız fotoğraf).
import { ApiError } from '../../../common/http/api-error.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { FillAuthService } from './fill-auth.service.js';
import { FillRepository } from '../repositories/fill.repository.js';
import { cleanPhoto } from '../lib/photo.js';
import { cleanDocument } from '../lib/document.js';
import { kabulTurleri, type KabulTuru } from '../../settings/photo-policy.js';

@Injectable()
export class PhotoService {
  private active = 0;
  constructor(
    private readonly auth: FillAuthService,
    private readonly repo: FillRepository,
  ) {}

  private async resolve(token: string, cookie: unknown, key: string, tur?: KabulTuru) {
    const { davet } = await this.auth.yetki(token, cookie);
    const question = (await this.repo.questionMap(davet.version_id)).find(
      (q) => q.client_id === key && q.type === 'photo',
    );
    if (!question) throw new ApiError(400, 'PHOTO_QUESTION_INVALID');
    if (tur && !kabulTurleri(await this.repo.questionAccept(question.id)).has(tur)) {
      throw new ApiError(400, 'PHOTO_KIND_NOT_ALLOWED');
    }
    return { davet, question };
  }

  async thumb(token: string, cookie: unknown, key: string, id: string) {
    const { davet, question } = await this.resolve(token, cookie, key);
    const thumb = await this.repo.pendingThumb(davet.invitation_id, question.id, id);
    if (!thumb) throw new NotFoundException();
    return thumb;
  }

  /** Bekleyen belgenin adı/türü/boyutu */
  async documentInfo(token: string, cookie: unknown, key: string, id: string) {
    const { davet, question } = await this.resolve(token, cookie, key);
    const info = await this.repo.pendingDocument(davet.invitation_id, question.id, id);
    if (!info) throw new NotFoundException();
    return info;
  }

  async documentFile(token: string, cookie: unknown, key: string, id: string) {
    const { davet, question } = await this.resolve(token, cookie, key);
    const file = await this.repo.pendingDocumentFile(davet.invitation_id, question.id, id);
    if (!file) throw new NotFoundException();
    return file;
  }

  async discard(token: string, cookie: unknown, key: string, id: string) {
    const { davet, question } = await this.resolve(token, cookie, key);
    await this.repo.discardPhoto(davet.invitation_id, question.id, id);
  }

  async upload(token: string, cookie: unknown, key: string, file?: Buffer) {
    if (!file) throw new ApiError(400, 'PHOTO_INVALID');
    const { davet, question } = await this.resolve(token, cookie, key, 'photo');
    return this.sirayla(async () => {
      const photo = await cleanPhoto(file);
      return this.repo.savePhoto(davet.tenant_id, davet.invitation_id, question.id, photo);
    });
  }

  async uploadDocument(token: string, cookie: unknown, key: string, file?: { buffer: Buffer; originalname: string }) {
    if (!file) throw new ApiError(400, 'DOCUMENT_INVALID');
    const { davet, question } = await this.resolve(token, cookie, key, 'document');
    return this.sirayla(async () => {
      const doc = cleanDocument(file.buffer, utf8Ad(file.originalname));
      const saved = await this.repo.savePhoto(davet.tenant_id, davet.invitation_id, question.id, { ...doc, kind: 'document' });
      return { ...saved, name: doc.name, mime: doc.mime, size: doc.image.length };
    });
  }

  // Aynı anda en çok 2 işlem (görsel/belge çözümleme işlemciyi yorar)
  private async sirayla<T>(is: () => Promise<T>): Promise<T> {
    if (this.active >= 2) throw new ApiError(429, 'PHOTO_BUSY');
    this.active++;
    try {
      return await is();
    } finally {
      this.active--;
    }
  }
}

/** Çok parçalı istekte dosya adı latin1 çözülür; Türkçe karakterler için UTF-8'e geri çevrilir. */
function utf8Ad(ad: string): string {
  const u = Buffer.from(ad, 'latin1').toString('utf8');
  return u.includes('\uFFFD') ? ad : u;
}
