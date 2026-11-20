// WhatsApp yönlendirici (Faz 5 / 5.10b): her mesaj kurumunun Ayarlar → WhatsApp hesabıyla gider.
// WHATSAPP_DRIVER bu sınıftır. SmsRouter ile aynı düzen: kurum başına 60 sn önbellek, Ayarlar'da
// kaydedince unut(). Hesap yoksa sahte sürücü (accountId null).
import { Injectable, Logger } from '@nestjs/common';
import type {
  WaGonderim,
  WaSonuc,
  WhatsappDriver,
} from '../messaging.types.js';
import { ChannelAccountService } from './channel-account.service.js';
import {
  WhatsappDriverBuilder,
  waAyarlari,
} from './whatsapp-driver.builder.js';

const OMUR_MS = 60_000;

interface Kayit {
  at: number;
  surucu: WhatsappDriver;
  accountId: string | null;
}

@Injectable()
export class WhatsappRouter implements WhatsappDriver {
  readonly name = 'hesap';
  private readonly log = new Logger('WhatsAppYonlendirici');
  private readonly onbellek = new Map<string, Kayit>();

  constructor(
    private readonly hesaplar: ChannelAccountService,
    private readonly builder: WhatsappDriverBuilder,
  ) {}

  unut(tenantId: string): void {
    this.onbellek.delete(tenantId);
  }

  private async cozumle(tenantId: string | undefined): Promise<Kayit> {
    if (!tenantId)
      return { at: 0, surucu: this.builder.kur(null), accountId: null };
    const k = this.onbellek.get(tenantId);
    if (k && Date.now() - k.at < OMUR_MS) return k;
    const a = await this.hesaplar.acik(tenantId, 'whatsapp');
    const hesap = a
      ? {
          provider: a.provider,
          settings: waAyarlari(a.settings),
          secret: a.secret,
        }
      : null;
    const surucu = this.builder.kur(hesap);
    const yeni: Kayit = {
      at: Date.now(),
      surucu,
      accountId: a && a.provider === 'meta' ? a.id : null,
    };
    if (!k || k.accountId !== yeni.accountId) {
      this.log.log(`Kurum ${tenantId}: ${surucu.name}`);
    }
    this.onbellek.set(tenantId, yeni);
    return yeni;
  }

  async send(m: WaGonderim): Promise<WaSonuc> {
    const k = await this.cozumle(m.tenantId);
    const s = await k.surucu.send(m);
    return { ...s, accountId: k.accountId };
  }
}
