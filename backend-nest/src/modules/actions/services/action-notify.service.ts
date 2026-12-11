// Aksiyon bildirimleri (Faz 6 / 6.4, plan K9, G7): e-posta (Faz 5 SMTP) + panel zili (24 Kasım).
//   - Atama: sorumlu değişince (kendine atamada değil) sorumluya bir posta — arka planda, isteği bekletmez.
//   - Hatırlatma (057): son güne 2 gün kala, sorumlu başına tek posta; her son tarih için bir kez.
//   - Gecikme: zamanlayıcı turunda, İstanbul 09:00'dan sonra; sorumlu başına GÜNDE BİR posta, gecikmiş
//     bütün işleri tek postada. Gün `overdue_notified_on`'a önce yazılır (iki zamanlayıcı aynı postayı
//     iki kez atmaz); posta gidemese de o gün yeniden denenmez (günlükte uyarı kalır).
// SMTP yoksa posta sahte sürücüye düşer (gönderilmez); panelde gecikmiş sayısı yine görünür.
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { maskeliAdres } from '../../mail/services/mail-drivers.js';
import { MailService } from '../../mail/services/mail.service.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import {
  aksiyonLinki,
  atamaPostasi,
  gecikmePostasi,
  hatirlatmaPostasi,
  paylasimLinki,
  postaSaatiMi,
} from '../lib/action-mail.js';
import { bugunIstanbul } from '../lib/action-rules.js';
import { ActionsRepository } from '../repositories/actions.repository.js';
import { ActionShareService } from './action-share.service.js';

@Injectable()
export class ActionNotifyService {
  private readonly log = new Logger('AksiyonBildirimi');
  /** Son atama postasının işi; beklenmez, testler bekleyebilsin diye tutulur. */
  sonPosta: Promise<void> = Promise.resolve();

  constructor(
    private readonly repo: ActionsRepository,
    private readonly posta: MailService,
    private readonly cfg: ConfigService,
    private readonly zil: NotificationsService,
    private readonly paylasim: ActionShareService,
  ) {}

  private panelUrl(): string {
    return this.cfg.get<string>('PANEL_URL') ?? 'http://localhost:5173';
  }

  /** Atama postası (arka planda). */
  atandi(v: {
    actionId: string;
    ownerId: string;
    atayan: string;
    baslik: string;
    sonTarih: string | null;
  }): void {
    this.sonPosta = (async () => {
      const k = await this.repo.postaAlicisi(v.ownerId);
      if (!k) return;
      // Zil: atama her seferinde yeni olay (yeniden atamada da düşsün)
      await this.zil.ekle({
        tenantId: k.tenantId,
        userId: v.ownerId,
        kind: 'action_assigned',
        text: `Size aksiyon atandı: ${v.baslik} (atayan: ${v.atayan}).`,
        href: `/aksiyonlar/${v.actionId}`,
        dedupeKey: `action_assigned:${v.actionId}:${Date.now()}`,
      });
      if (!k.email) return;
      let link = aksiyonLinki(this.panelUrl(), v.actionId);
      try {
        const token = await this.paylasim.olustur(k.tenantId, v.actionId, v.ownerId);
        link = paylasimLinki(this.panelUrl(), token);
      } catch (e) {
        this.log.warn(`Paylaşım linki üretilemedi (aksiyon ${v.actionId}): ${(e as Error).message}`);
      }
      try {
        await this.posta.send({
          to: k.email,
          tenantId: k.tenantId,
          ...atamaPostasi({
            ad: k.name.split(' ')[0] || k.name,
            kurum: k.kurum,
            atayan: v.atayan,
            baslik: v.baslik,
            sonTarih: v.sonTarih,
            link,
          }),
        });
      } catch (e) {
        this.log.warn(
          `Atama postası gitmedi (${maskeliAdres(k.email)}): ${(e as Error).message}`,
        );
      }
    })().catch((e) => this.log.warn(`Atama postası: ${(e as Error).message}`));
  }

  /** Zamanlayıcı adımı: hatırlatma postaları (son güne 2 gün kala). Döner: gönderilen posta sayısı. */
  async hatirlatmaTuru(
    simdi = new Date(),
    kiraci: string | null = null,
  ): Promise<number> {
    if (!postaSaatiMi(simdi)) return 0;
    const isler = await this.repo.hatirlatmaTalebi(bugunIstanbul(simdi), kiraci);
    const sahibe = new Map<string, typeof isler>();
    for (const x of isler)
      sahibe.set(x.owner_id, [...(sahibe.get(x.owner_id) ?? []), x]);
    let giden = 0;
    for (const [sahip, liste] of sahibe) {
      const k = await this.repo.postaAlicisi(sahip);
      if (!k?.email) continue;
      try {
        await this.posta.send({
          to: k.email,
          tenantId: k.tenantId,
          ...hatirlatmaPostasi({
            ad: k.name.split(' ')[0] || k.name,
            kurum: k.kurum,
            isler: liste.map((x) => ({
              baslik: x.title,
              sonTarih: x.due_on,
              link: aksiyonLinki(this.panelUrl(), x.id),
            })),
          }),
        });
        giden++;
      } catch (e) {
        this.log.warn(
          `Hatırlatma postası gitmedi (${maskeliAdres(k.email)}): ${(e as Error).message}`,
        );
        await this.repo.hatirlatmaGeriAl(liste);
      }
    }
    return giden;
  }

  /** Zamanlayıcı adımı: gecikme postaları. Döner: gönderilen posta sayısı. */
  async gecikmeTuru(
    simdi = new Date(),
    kiraci: string | null = null,
  ): Promise<number> {
    if (!postaSaatiMi(simdi)) return 0;
    const bugun = bugunIstanbul(simdi);
    const isler = await this.repo.gecikmeTalebi(bugun, kiraci);
    const sahibe = new Map<string, typeof isler>();
    for (const x of isler)
      sahibe.set(x.owner_id, [...(sahibe.get(x.owner_id) ?? []), x]);

    let giden = 0;
    for (const [sahip, liste] of sahibe) {
      const k = await this.repo.postaAlicisi(sahip);
      if (!k) continue;
      // Zil: gecikmiş her iş için günde bir bildirim
      for (const x of liste)
        await this.zil.ekle({
          tenantId: k.tenantId,
          userId: sahip,
          kind: 'action_overdue',
          text: `Aksiyonun süresi geçti: ${x.title}.`,
          href: `/aksiyonlar/${x.id}`,
          dedupeKey: `action_overdue:${x.id}:${bugun}`,
        });
      if (!k.email) continue;
      try {
        await this.posta.send({
          to: k.email,
          tenantId: k.tenantId,
          ...gecikmePostasi({
            ad: k.name.split(' ')[0] || k.name,
            kurum: k.kurum,
            isler: liste.map((x) => ({
              baslik: x.title,
              sonTarih: x.due_on,
              link: aksiyonLinki(this.panelUrl(), x.id),
            })),
          }),
        });
        giden++;
      } catch (e) {
        this.log.warn(
          `Gecikme postası gitmedi (${maskeliAdres(k.email)}): ${(e as Error).message}`,
        );
      }
    }
    return giden;
  }
}
