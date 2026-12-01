// WhatsApp webhook bildirimlerinin işlenişi (30 Kasım plan, 4–5. adım).
// Durum: iletildi / okundu ileri yazılır; "gitmedi" ilk bildirimde mesajı başarısız yapar ve
// "Sırayla" modunda aynı davet sıradaki kanaldan gider. Tekrar gelen bildirim durumu değiştirmez;
// "gitmedi"nin tekrarında yalnız yedek kanal yeniden denenir (önceki işlem yarıda kaldıysa).
// Gelen mesaj: DUR / İPTAL / STOP → kişinin WhatsApp izni kapanır; diğer metinler saklanmaz, günlüğe yazılmaz.
import { Injectable } from '@nestjs/common';
import { normPhone } from '../../../common/text/phone.js';
import { PeopleCryptoService } from '../../people/services/people-crypto.service.js';
import {
  durIstegi,
  type MetaDurum,
  type MetaGelen,
} from '../lib/meta-webhook.js';
import { WhatsappStatusRepository } from '../repositories/whatsapp-status.repository.js';
import { MessageWorkerService } from './message-worker.service.js';
import { sonradanSebep } from './meta-whatsapp.driver.js';
import type { WebhookHesabi } from './webhook-account.service.js';

@Injectable()
export class WhatsappStatusService {
  constructor(
    private readonly repo: WhatsappStatusRepository,
    private readonly worker: MessageWorkerService,
    private readonly crypto: PeopleCryptoService,
  ) {}

  /** Döner: bir şey değiştiyse true. "gönderildi" bildirimi zaten bildiğimiz durum: yok sayılır. */
  async durumYaz(h: WebhookHesabi, d: MetaDurum): Promise<boolean> {
    if (d.durum === 'delivered' || d.durum === 'read')
      return this.repo.ilerlet(h.id, d.wamid, d.durum, d.zaman);
    if (d.durum !== 'failed') return false;
    const sebep = sonradanSebep(d.hataKodu);
    const r = await this.repo.basarisiz(h.id, d.wamid, sebep, d.zaman);
    if (!r) return false;
    // Tekrar bildirimde de çalışır: yedek kaydı ve engel tekrara dayanıklı (ikinci mesaj oluşmaz)
    await this.worker.sonradanBasarisiz(r.id, sebep);
    return r.yeni;
  }

  /** Döner: bir kişinin izni kapandıysa true. Kişi numarasıyla, yalnız hesabın kurumunda aranır. */
  async gelenMesaj(h: WebhookHesabi, g: MetaGelen): Promise<boolean> {
    if (!durIstegi(g.metin)) return false;
    const tel = normPhone(g.from); // Meta "905551112233" gönderir
    if (!tel) return false;
    return (
      (await this.repo.waKapat(h.tenantId, this.crypto.phoneIndex(tel))) > 0
    );
  }
}
