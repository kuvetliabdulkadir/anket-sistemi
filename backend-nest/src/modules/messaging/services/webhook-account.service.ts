// WhatsApp webhook'unun hesap tarafı (göç 058). Meta uygulama anahtarı (App Secret) gelen isteğin
// imzasını doğrulamak içindir; şifreli durur, ekrana yalnız son 4 hane gider.
// Doğrulama kodu Meta panelinde adres eklenirken girilir: sistem bir kez üretir, sonra değişmez.
import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decrypt, encrypt, loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { WebhookAccountRepository } from '../repositories/webhook-account.repository.js';

export const WEBHOOK_YOLU = '/api/webhook/whatsapp';

export interface WebhookGorunumu {
  /** Meta paneline girilecek adres (FILL_URL'nin kökü + yol); FILL_URL yoksa null. */
  url: string | null;
  verifyToken: string | null;
  appSecretSet: boolean;
  appSecretLast4: string | null;
  lastWebhookAt: string | null;
}

/** Bildirimi işlemek için: hesap + açık anahtar. */
export interface WebhookHesabi {
  id: string;
  tenantId: string;
  appSecret: string | null;
}

@Injectable()
export class WebhookAccountService {
  private anahtar?: Buffer;

  constructor(
    private readonly cfg: ConfigService,
    private readonly repo: WebhookAccountRepository,
  ) {}

  // Kanal hesabıyla aynı alt anahtar (channel-secret)
  private key(): Buffer {
    this.anahtar ??= deriveKey(loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')), 'channel-secret');
    return this.anahtar;
  }

  /** Site kökü: doldurma linkleri internetten açıldığı için webhook da aynı kökte. */
  private adres(): string | null {
    const taban = this.cfg.get<string>('FILL_URL');
    if (!taban) return null;
    try {
      return new URL(taban).origin + WEBHOOK_YOLU;
    } catch {
      return null;
    }
  }

  /** Ayarlar ekranı için. Meta hesabı varsa doğrulama kodu yoksa burada üretilir. */
  async gorunumu(tenantId: string): Promise<WebhookGorunumu | null> {
    let s = await this.repo.kiracininki(tenantId);
    if (!s) return null;
    if (!s.webhook_verify_token) {
      await this.repo.koduKur(s.id, randomBytes(24).toString('base64url'));
      s = (await this.repo.kiracininki(tenantId))!;
    }
    return {
      url: this.adres(),
      verifyToken: s.webhook_verify_token,
      appSecretSet: s.webhook_secret_enc !== null,
      appSecretLast4: s.webhook_secret_last4 || null,
      lastWebhookAt: s.last_webhook_at ? new Date(s.last_webhook_at).toISOString() : null,
    };
  }

  /** Uygulama anahtarını kaydeder. Meta hesabı yoksa false. */
  async anahtarKaydet(tenantId: string, deger: string, userId: string): Promise<boolean> {
    const s = await this.repo.kiracininki(tenantId);
    if (!s) return false;
    const d = deger.trim();
    await this.repo.anahtarYaz(s.id, encrypt(d, this.key()), d.length >= 8 ? d.slice(-4) : null, userId);
    return true;
  }

  async numaradan(phoneNumberId: string): Promise<WebhookHesabi | null> {
    const s = await this.repo.numaradan(phoneNumberId);
    if (!s) return null;
    return {
      id: s.id,
      tenantId: s.tenant_id,
      appSecret: s.webhook_secret_enc ? decrypt(s.webhook_secret_enc, this.key()) : null,
    };
  }

  kodVarMi(kod: string): Promise<boolean> {
    return this.repo.kodVarMi(kod);
  }

  bildirimGeldi(id: string): Promise<void> {
    return this.repo.bildirimGeldi(id);
  }
}
