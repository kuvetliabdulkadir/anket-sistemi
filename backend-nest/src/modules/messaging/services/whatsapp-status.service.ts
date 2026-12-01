// WhatsApp webhook bildirimlerinin işlenişi (30 Kasım plan, 4–5. adım).
// Durum: iletildi / okundu ileri yazılır; "gitmedi" ilk bildirimde mesajı başarısız yapar ve
// "Sırayla" modunda aynı davet sıradaki kanaldan gider. Tekrar gelen bildirim hiçbir şey yapmaz.
// Gelen mesaj: 5. adımda (DUR / İPTAL / STOP); diğer metinler saklanmaz.
import { Injectable } from '@nestjs/common';
import type { MetaDurum, MetaGelen } from '../lib/meta-webhook.js';
import { WhatsappStatusRepository } from '../repositories/whatsapp-status.repository.js';
import { MessageWorkerService } from './message-worker.service.js';
import { sonradanSebep } from './meta-whatsapp.driver.js';
import type { WebhookHesabi } from './webhook-account.service.js';

@Injectable()
export class WhatsappStatusService {
  constructor(
    private readonly repo: WhatsappStatusRepository,
    private readonly worker: MessageWorkerService,
  ) {}

  /** Döner: bir şey değiştiyse true. "gönderildi" bildirimi zaten bildiğimiz durum: yok sayılır. */
  async durumYaz(h: WebhookHesabi, d: MetaDurum): Promise<boolean> {
    if (d.durum === 'delivered' || d.durum === 'read')
      return this.repo.ilerlet(h.id, d.wamid, d.durum, d.zaman);
    if (d.durum !== 'failed') return false;
    const sebep = sonradanSebep(d.hataKodu);
    const id = await this.repo.basarisiz(h.id, d.wamid, sebep, d.zaman);
    if (!id) return false;
    await this.worker.sonradanBasarisiz(id, sebep);
    return true;
  }

  /** 5. adımda doldurulur; şimdilik gelen mesajlar yok sayılır (saklanmaz). */
  async gelenMesaj(_h: WebhookHesabi, _g: MetaGelen): Promise<boolean> {
    return false;
  }
}
