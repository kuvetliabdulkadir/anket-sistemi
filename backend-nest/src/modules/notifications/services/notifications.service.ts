// Panel bildirimleri (zil). Olaylar: gönderim tamamlandı, sonuçlar hazır (zamanlayıcı taraması),
// aksiyon atandı, aksiyon gecikti (aksiyon bildirim servisinden). Panel 60 sn'de bir listeyi yeniler.
// Bildirim yazılamazsa asıl iş bozulmaz: hata sunucu günlüğüne düşer.
import { Injectable, Logger } from '@nestjs/common';
import {
  NotificationsRepository,
  type YeniBildirim,
} from '../repositories/notifications.repository.js';

@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Bildirim');

  constructor(private readonly repo: NotificationsRepository) {}

  async ekle(b: YeniBildirim): Promise<void> {
    try {
      await this.repo.ekle(b);
    } catch (e) {
      this.log.warn(`Bildirim yazılamadı (${b.kind}): ${(e as Error).message}`);
    }
  }

  async liste(userId: string) {
    const satirlar = await this.repo.liste(userId);
    return satirlar.map((r) => ({
      id: r.id,
      kind: r.kind,
      text: r.text,
      createdAt: r.createdAt.toISOString(),
      read: r.read,
      ...(r.href ? { href: r.href } : {}),
    }));
  }

  async okundu(userId: string, id: string): Promise<void> {
    if (!/^\d{1,18}$/.test(id)) return; // bigint'e çevrilemeyen kimlik 500 vermesin
    await this.repo.okundu(userId, id);
  }

  hepsiOkundu(userId: string): Promise<void> {
    return this.repo.hepsiOkundu(userId);
  }

  /** Zamanlayıcı adımı: gönderim olayları. */
  gonderimTaramasi(
    simdi = new Date(),
    kiraci: string | null = null,
  ): Promise<number> {
    return this.repo.gonderimTaramasi(simdi, kiraci);
  }
}
