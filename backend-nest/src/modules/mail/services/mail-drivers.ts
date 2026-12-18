// E-posta sürücüleri (Faz 5 / 5.7): SMTP (nodemailer), sahte, geliştirme izin listesi.
import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import {
  MailSendError,
  type MailDriver,
  type MailGonderim,
  type MailHataKodu,
} from '../mail.types.js';

/** Ayarlar → E-posta'daki açık alanlar (parola ayrı, şifreli). */
export interface SmtpAyarlari {
  host: string;
  port: number;
  /** tls: baştan şifreli (465) · starttls: düz başlayıp şifreye geçer (587) · none: şifresiz */
  security: 'tls' | 'starttls' | 'none';
  username: string;
  from: string;
  fromName: string;
}

/** Aynı makinedeki posta aktarıcısı: trafik ağa çıkmaz, şifresiz bağlanılabilir. */
export const yerelSunucu = (host: string) =>
  /^(localhost|127\.0\.0\.1|::1)$/i.test(host.trim());

/**
 * Canlıda şifresiz SMTP yasak (parola sıfırlama bağlantıları da bu kanaldan gider); yalnız
 * aynı makinedeki aktarıcıya izin var. Ayarlar ekranı kaydetmez, sürücü de şifre ister.
 */
export const sifresizYasak = (a: Pick<SmtpAyarlari, 'security' | 'host'>) =>
  process.env.NODE_ENV === 'production' && a.security === 'none' && !yerelSunucu(a.host);

export function smtpAyarlari(v: Record<string, unknown>): SmtpAyarlari {
  const g = String(v.security ?? 'starttls');
  return {
    host: String(v.host ?? ''),
    port: Number(v.port ?? 587),
    security: g === 'tls' || g === 'none' ? g : 'starttls',
    username: String(v.username ?? ''),
    from: String(v.from ?? ''),
    fromName: String(v.fromName ?? ''),
  };
}

/**
 * .env yedeği: Ayarlar → E-posta'da hesap yoksa kullanılır (SMS'teki "ortam yedeği" gibi).
 * SMTP_HOST ve SMTP_FROM yoksa null. Parola yalnız sunucuda kalır, panele hiç dönmez.
 */
export function ortamSmtp(
  get: (k: string) => string | undefined,
): { ayar: SmtpAyarlari; parola: string } | null {
  const v = (k: string) => (get(k) ?? '').trim();
  if (!v('SMTP_HOST') || !v('SMTP_FROM')) return null;
  return {
    ayar: smtpAyarlari({
      host: v('SMTP_HOST'),
      port: v('SMTP_PORT') ? Number(v('SMTP_PORT')) : 587,
      security: v('SMTP_SECURITY') || 'starttls',
      username: v('SMTP_USER'),
      from: v('SMTP_FROM'),
      fromName: v('SMTP_FROM_NAME'),
    }),
    parola: get('SMTP_PASS') ?? '',
  };
}

/** nodemailer hata kodu → ekrandaki kod. */
export function hataKodu(e: unknown): MailHataKodu {
  const k = (e as { code?: string; responseCode?: number })?.code ?? '';
  if (k === 'EAUTH') return 'AUTH_FAILED';
  if (k === 'EENVELOPE') {
    // Gönderen veya politika reddi alıcı adresini kalıcı olarak engellememeli.
    const { command, response } = e as { command?: string; response?: string };
    return command === 'RCPT TO' && /^5\d{2}[ -]5\.1\.[13]\b/.test(response ?? '')
      ? 'INVALID_ADDRESS' : 'SEND_FAILED';
  }
  if (
    [
      'ECONNECTION',
      'ETIMEDOUT',
      'ESOCKET',
      'EDNS',
      'ECONNREFUSED',
      'ETLS',
    ].includes(k)
  )
    return 'CONNECTION_FAILED';
  return 'SEND_FAILED';
}

/** "ayse@ornek.com" → "a•••@ornek.com" (günlükte adres açık yazılmaz). */
export const maskeliAdres = (a: string) => a.replace(/^(.).*(@.*)$/, '$1•••$2');

export class SmtpMailDriver implements MailDriver {
  readonly name = 'smtp';
  private readonly log = new Logger('SmtpEposta');
  private readonly tasiyici: ReturnType<typeof nodemailer.createTransport>;

  constructor(
    private readonly ayar: SmtpAyarlari,
    parola: string,
  ) {
    this.tasiyici = nodemailer.createTransport({
      host: ayar.host,
      port: ayar.port,
      secure: ayar.security === 'tls',
      // .env yedeğinden ya da eski kayıttan "şifresiz" gelse de canlıda STARTTLS zorunlu
      requireTLS: ayar.security === 'starttls' || sifresizYasak(ayar),
      ignoreTLS: ayar.security === 'none' && !sifresizYasak(ayar),
      auth: ayar.username ? { user: ayar.username, pass: parola } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send(m: MailGonderim): Promise<{ messageId: string }> {
    try {
      const r = await this.tasiyici.sendMail({
        from: this.ayar.fromName
          ? { name: this.ayar.fromName, address: this.ayar.from }
          : this.ayar.from,
        to: m.to,
        subject: m.subject,
        text: m.text,
        html: m.html,
        ...(m.listUnsubscribe
          ? { list: { unsubscribe: m.listUnsubscribe } }
          : {}),
      });
      return { messageId: String(r.messageId ?? '') };
    } catch (e) {
      // Sunucunun asıl cevabı ekrana gitmez; sebebi bulmak için günlüğe yazılır (parola yok)
      const h = e as { code?: string; response?: string; message?: string };
      this.log.warn(
        `${h.code ?? '?'} · ${maskeliAdres(this.ayar.from)} → ${maskeliAdres(m.to)} · ${h.response ?? h.message ?? ''}`,
      );
      throw new MailSendError(hataKodu(e));
    }
  }
}

/**
 * Sahte sürücü: hiçbir şey göndermez. Geliştirmede LOG_RESET_LINKS=true ise metin (bağlantı dahil)
 * günlüğe düşer — SMTP yokken parola bağlantısına ulaşmanın yolu (eski davranış, Faz 1).
 * Üretimde metin hiç yazılmaz: günlüğü okuyan biri bağlantıyla hesabı ele geçirebilirdi.
 */
export class FakeMailDriver implements MailDriver {
  readonly name = 'fake';
  private readonly log = new Logger('SahteEposta');

  async send(m: MailGonderim): Promise<{ messageId: string }> {
    if (
      process.env.LOG_RESET_LINKS === 'true' &&
      process.env.NODE_ENV !== 'production'
    ) {
      this.log.log(`→ ${maskeliAdres(m.to)} · ${m.subject}\n${m.text}`);
    }
    return { messageId: `fake-${randomUUID()}` };
  }
}

/** "a@x.com, @ozbag.com.tr" → tam adres ya da @alan adı kuralları. */
export function postaIzinListesi(
  ham: string | undefined,
): (adres: string) => boolean {
  const kurallar = (ham ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return (adres) => {
    const a = adres.trim().toLowerCase();
    return kurallar.some((k) => (k.startsWith('@') ? a.endsWith(k) : a === k));
  };
}

/** Üretim dışı: gerçek e-posta yalnız MAIL_ALLOWLIST'teki adreslere; diğerleri sahte sürücüye. */
export class PostaIzinListesiDriver implements MailDriver {
  readonly name: string;
  constructor(
    private readonly gercek: MailDriver,
    private readonly sahte: MailDriver,
    private readonly izinli: (adres: string) => boolean,
  ) {
    this.name = `${gercek.name}+izin-listesi`;
  }

  send(m: MailGonderim) {
    return this.izinli(m.to) ? this.gercek.send(m) : this.sahte.send(m);
  }
}
