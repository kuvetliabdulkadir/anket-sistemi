// Tekrarlayan gönderim bildirimleri: dönem atlanınca ya da tanım duraklatılınca tanımlayana
// panel zili + e-posta. Bildirim hatası dönem ilerlemesini asla bozmaz (günlükte uyarı kalır).
// Tanımlayan pasifse hiçbir şey gitmez; e-postası yoksa yalnız zil düşer.
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { maskeliAdres } from '../../mail/services/mail-drivers.js';
import { MailService } from '../../mail/services/mail.service.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import {
  atlamaPostasi,
  duraklatmaPostasi,
  sebepMetni,
  tekrarLinki,
} from '../lib/recurrence-mail.js';
import {
  RecurrencesRepository,
  type TekrarSatiri,
} from '../repositories/recurrences.repository.js';

@Injectable()
export class RecurrenceNotifyService {
  private readonly log = new Logger('TekrarlamaBildirimi');

  constructor(
    private readonly repo: RecurrencesRepository,
    private readonly posta: MailService,
    private readonly cfg: ConfigService,
    private readonly zil: NotificationsService,
  ) {}

  /** Dönem atlandı (sebep: hata kodu ya da 'missed'). */
  atlandi(r: TekrarSatiri, no: number, kod: string): Promise<void> {
    const sebep = sebepMetni(kod);
    return this.gonder(r, {
      kind: 'recurrence_skipped',
      text: `Tekrarlayan gönderim "${r.name}" ${no}. dönemi açılmadı: ${sebep}.`,
      dedupeKey: `recurrence_skipped:${r.id}:${no}`,
      posta: (ad, link) =>
        atlamaPostasi({ ad, tanim: r.name, no, sebep, link }),
    });
  }

  /** Tanım duraklatıldı ('permission' ya da 'survey'). */
  duraklatildi(r: TekrarSatiri, kod: 'permission' | 'survey'): Promise<void> {
    const sebep = sebepMetni(kod);
    return this.gonder(r, {
      kind: 'recurrence_paused',
      text: `Tekrarlayan gönderim "${r.name}" duraklatıldı: ${sebep}.`,
      dedupeKey: `recurrence_paused:${r.id}:${r.runs_done}`,
      posta: (ad, link) => duraklatmaPostasi({ ad, tanim: r.name, sebep, link }),
    });
  }

  private async gonder(
    r: TekrarSatiri,
    v: {
      kind: 'recurrence_skipped' | 'recurrence_paused';
      text: string;
      dedupeKey: string;
      posta: (ad: string, link: string) => ReturnType<typeof atlamaPostasi>;
    },
  ): Promise<void> {
    try {
      const k = await this.repo.tanimlayan(r.created_by);
      if (!k) return;
      const href = `/gonderimler/tekrarlayan/${r.id}`;
      await this.zil.ekle({
        tenantId: k.tenantId,
        userId: r.created_by,
        kind: v.kind,
        text: v.text,
        href,
        dedupeKey: v.dedupeKey,
      });
      if (!k.email) return;
      const panel = this.cfg.get<string>('PANEL_URL') ?? 'http://localhost:5173';
      try {
        await this.posta.send({
          to: k.email,
          tenantId: k.tenantId,
          ...v.posta(k.name.split(' ')[0] || k.name, tekrarLinki(panel, r.id)),
        });
      } catch (e) {
        this.log.warn(
          `Tekrarlama postası gitmedi (${maskeliAdres(k.email)}): ${(e as Error).message}`,
        );
      }
    } catch (e) {
      this.log.warn(`Tekrarlama bildirimi (${r.id}): ${(e as Error).message}`);
    }
  }
}
