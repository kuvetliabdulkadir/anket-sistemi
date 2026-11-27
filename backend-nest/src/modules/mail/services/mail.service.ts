// E-posta gönderimi (Faz 5 / 5.7, K8): her posta kurumun Ayarlar → E-posta (SMTP) hesabıyla gider.
// Hesap yoksa .env yedeği (SMTP_*); o da yoksa ya da "gönderme" seçiliyse sahte sürücü
// (geliştirmede LOG_RESET_LINKS ile günlüğe).
// SMS yönlendiricisiyle aynı düzen: kurulan sürücü 60 sn önbellekte, kaydedince hemen silinir.
// GÜVENLİK: üretim dışında gerçek e-posta yalnız MAIL_ALLOWLIST'teki adreslere.
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChannelAccountService } from '../../messaging/services/channel-account.service.js';
import type { MailDriver, MailGonderim } from '../mail.types.js';
import {
  FakeMailDriver,
  PostaIzinListesiDriver,
  SmtpMailDriver,
  ortamSmtp,
  postaIzinListesi,
  smtpAyarlari,
} from './mail-drivers.js';

const OMUR_MS = 60_000;

/** Testler bunu değiştirir: gerçek SMTP'ye gidilmez. */
@Injectable()
export class MailDriverBuilder {
  constructor(private readonly cfg: ConfigService) {}

  kur(
    h: {
      provider: string;
      settings: Record<string, unknown>;
      secret: string;
    } | null,
  ): MailDriver {
    const sahte = new FakeMailDriver();
    // Panelde hesap hiç yoksa .env yedeği; panelde "Gönderme" seçiliyse yedeğe düşülmez
    const ortam = h ? null : ortamSmtp((k) => this.cfg.get<string>(k));
    let gercek: SmtpMailDriver;
    if (ortam) gercek = new SmtpMailDriver(ortam.ayar, ortam.parola);
    else if (h && h.provider === 'smtp')
      gercek = new SmtpMailDriver(smtpAyarlari(h.settings), h.secret);
    else return sahte;
    if (process.env.NODE_ENV === 'production') return gercek;
    return new PostaIzinListesiDriver(
      gercek,
      sahte,
      postaIzinListesi(this.cfg.get<string>('MAIL_ALLOWLIST')),
    );
  }
}

@Injectable()
export class MailService {
  private readonly onbellek = new Map<
    string,
    { at: number; surucu: MailDriver }
  >();

  constructor(
    private readonly hesaplar: ChannelAccountService,
    private readonly builder: MailDriverBuilder,
  ) {}

  /** Ayarlar → E-posta kaydedilince. */
  unut(tenantId: string): void {
    this.onbellek.delete(tenantId);
  }

  /** Kurumun hesabıyla kurulan sürücü (Ayarlar'daki test postası da bunu kullanır). */
  async surucu(tenantId: string | undefined): Promise<MailDriver> {
    if (!tenantId) return this.builder.kur(null);
    const k = this.onbellek.get(tenantId);
    if (k && Date.now() - k.at < OMUR_MS) return k.surucu;
    const a = await this.hesaplar.acik(tenantId, 'email');
    const surucu = this.builder.kur(a);
    this.onbellek.set(tenantId, { at: Date.now(), surucu });
    return surucu;
  }

  /**
   * Anket daveti e-postayla gidebilir mi: canlıda gerçek SMTP (panel hesabı ya da .env yedeği) şart;
   * yoksa / "Gönderme" seçiliyse kanal kapalı sayılır, sıradaki kanala geçilir. Geliştirmede sahte
   * sürücü de "hazır" (SMS'teki gibi; posta yalnız günlüğe / MAIL_ALLOWLIST'e).
   */
  async hazirMi(tenantId: string): Promise<boolean> {
    if (process.env.NODE_ENV !== 'production') return true;
    return (await this.surucu(tenantId)).name !== 'fake';
  }

  async send(m: MailGonderim): Promise<{ messageId: string }> {
    return (await this.surucu(m.tenantId)).send(m);
  }
}
