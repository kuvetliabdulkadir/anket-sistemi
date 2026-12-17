// Portal bağlantısı (göç 064): ayarlar, talep kuyruğu, zamanlayıcı turu, webhook ile kapanış.
// Akış: kuraldan aksiyon açılır → talep kuyruğa alınır → tur() portala açar → portaldan webhook (anlık) ya da
// yoklama (webhook gelmezse yedek) kapanışı getirir → aksiyon 'tamamlandı' olur.
// Yönetim yalnız süper yönetici. Hatalar: 403, 404, 422 {baseUrl|authKind|authHeader|secret|createPath|statusPath|closedStatuses}.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/http/api-error.js';
import { decrypt, encrypt, loadKey } from '../../common/security/crypto.js';
import { deriveKey } from '../../common/security/keys.js';
import { integrationTarget, IntegrationTargetError } from '../../common/security/integration-http.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { aksiyonLinki, raporLinki } from '../actions/lib/action-mail.js';
import { SchedulerService } from '../scheduler/services/scheduler.service.js';
import { durumKapali, KAPALI_DURUMLAR, PortalHata, type PortalBaglanti } from './portal-driver.js';
import { portalSurucusu } from './portal-drivers.js';
import { PortalRepository, type BaglantiSatiri } from './portal.repository.js';

const hata = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND'),
  validation: (f: Record<string, string>) => new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

export interface PortalGirdisi {
  driver?: unknown; baseUrl?: unknown; createPath?: unknown; statusPath?: unknown; authKind?: unknown;
  authHeader?: unknown; secret?: unknown; enabled?: unknown; pollEnabled?: unknown; rotateWebhookSecret?: unknown; closedStatuses?: unknown;
}

@Injectable()
export class PortalService implements OnModuleInit {
  private readonly log = new Logger('Portal');
  private anahtar?: Buffer;

  constructor(
    private readonly repo: PortalRepository,
    private readonly cfg: ConfigService,
    private readonly audit: AuditService,
    private readonly scheduler: SchedulerService,
  ) {}

  private panelUrl(): string {
    return this.cfg.get<string>('PANEL_URL') ?? 'http://localhost:5173';
  }

  onModuleInit(): void {
    this.scheduler.adimEkle((simdi, kiraci) => this.tur(simdi, kiraci));
  }

  private key(): Buffer {
    this.anahtar ??= deriveKey(loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')), 'portal-secret');
    return this.anahtar;
  }
  private ensureSuper(user: SessionUser) {
    if (!user.isSuperAdmin) throw hata.forbidden();
  }
  private webhookAdresi(id: string): string | null {
    const taban = this.cfg.get<string>('FILL_URL');
    if (!taban) return null;
    try {
      return `${new URL(taban).origin}/api/webhook/portal/${id}`;
    } catch {
      return null;
    }
  }

  async get(user: SessionUser) {
    this.ensureSuper(user);
    const b = await this.repo.baglanti(user.tenantId);
    if (!b)
      return { configured: false, driver: 'sandbox', baseUrl: null, createPath: '/tickets', statusPath: '/tickets/{id}', authKind: 'none',
        authHeader: null, secretSet: false, secretLast4: null, webhookSecretSet: false, webhookLast4: null, webhookUrl: null, enabled: false, pollEnabled: true,
        closedStatuses: [...KAPALI_DURUMLAR] };
    return {
      configured: true, driver: b.driver, baseUrl: b.base_url, createPath: b.create_path, statusPath: b.status_path,
      authKind: b.auth_kind, authHeader: b.auth_header, secretSet: !!b.secret_enc, secretLast4: b.secret_last4,
      webhookSecretSet: !!b.webhook_secret_enc, webhookLast4: b.webhook_last4, webhookUrl: this.webhookAdresi(b.id),
      enabled: b.enabled, pollEnabled: b.poll_enabled, closedStatuses: b.closed_statuses,
    };
  }

  /** Kaydeder. Yeni webhook anahtarı yalnız üretildiği çağrıda `webhookSecret` olarak bir kez döner. */
  async save(user: SessionUser, g: PortalGirdisi, ip: string | null) {
    this.ensureSuper(user);
    const driver = g.driver === 'http' ? 'http' : 'sandbox';
    const metin = (x: unknown, en: number) => (typeof x === 'string' ? x.trim().slice(0, en) : '');
    const baseUrl = metin(g.baseUrl, 300) || null;
    const createPath = metin(g.createPath, 200) || '/tickets';
    const statusPath = metin(g.statusPath, 200) || '/tickets/{id}';
    const authKind = ['none', 'bearer', 'header'].includes(String(g.authKind)) ? (g.authKind as 'none' | 'bearer' | 'header') : 'none';
    const authHeader = metin(g.authHeader, 80) || null;
    const secret = metin(g.secret, 500);
    const enabled = g.enabled === true;
    if (driver === 'http') {
      if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) throw hata.validation({ baseUrl: 'invalid' });
      try {
        integrationTarget(baseUrl, this.cfg.get<string>('PORTAL_ALLOWED_TARGETS'));
      } catch (e) {
        if (e instanceof IntegrationTargetError) throw hata.validation({ baseUrl: 'invalid' });
        throw e;
      }
      if (!statusPath.includes('{id}')) throw hata.validation({ statusPath: 'invalid' });
      if (authKind === 'header' && !authHeader) throw hata.validation({ authHeader: 'required' });
    }
    // Kapalı durumlar: gönderilmezse mevcut korunur; küçük harf, kırpılmış, tekrarsız (1-20 eleman, her biri 1-40 karakter)
    let closedStatuses: string[] | null = null;
    if (g.closedStatuses !== undefined) {
      if (!Array.isArray(g.closedStatuses) || g.closedStatuses.some((x) => typeof x !== 'string')) throw hata.validation({ closedStatuses: 'invalid' });
      closedStatuses = [...new Set((g.closedStatuses as string[]).map((x) => x.trim().toLowerCase()).filter(Boolean))];
      if (closedStatuses.length < 1 || closedStatuses.length > 20 || closedStatuses.some((x) => x.length > 40))
        throw hata.validation({ closedStatuses: 'invalid' });
    }
    const webhookSecret = await this.repo.transaction(async (trx) => {
      const eski = await this.repo.kayitIcinBaglanti(trx, user.tenantId);
      const kokenDegisti = koken(eski?.base_url) !== koken(baseUrl);
      if (driver === 'http' && authKind !== 'none' && !secret && (kokenDegisti || !eski?.secret_enc)) {
        throw hata.validation({ secret: 'required' });
      }
      const yeniWebhook = g.rotateWebhookSecret === true || !eski?.webhook_secret_enc
        ? randomBytes(24).toString('base64url') : null;
      await this.repo.kaydet(trx, {
        tenantId: user.tenantId, driver, baseUrl, createPath, statusPath, authKind, authHeader, enabled,
        pollEnabled: g.pollEnabled !== false, closedStatuses,
        secret: secret ? { enc: encrypt(secret, this.key()), last4: secret.length >= 8 ? secret.slice(-4) : null }
          : kokenDegisti ? null : undefined,
        webhook: yeniWebhook ? { enc: encrypt(yeniWebhook, this.key()), last4: yeniWebhook.slice(-4) } : null,
      });
      // K1: portal türü ya da adresi değiştiyse eski portalda açılmış talepler yeni portala sorulmaz
      // (orada yoklar, sonsuza dek 404 alır). Bekleyen (henüz gönderilmemiş) talepler yeni portala gider.
      if (eski && (eski.driver !== driver || kokenDegisti))
        await this.repo.eskiPortalTalepleri(trx, user.tenantId);
      await this.audit.append(trx, { tenantId: user.tenantId, actorId: user.userId, action: 'portal.update', subjectType: 'portal',
        subjectId: null, meta: { driver, enabled }, ip });
      return yeniWebhook;
    });
    return { ...(await this.get(user)), webhookSecret };
  }

  /** Aksiyon açıldığında çağrılır; bağlantı açıksa talep kuyruğa girer (hata aksiyonu bozmaz). */
  async kuyrugaAl(tenantId: string, actionId: string): Promise<void> {
    const b = await this.repo.baglanti(tenantId);
    if (b?.enabled) await this.repo.kuyrugaAl(tenantId, actionId);
  }

  private baglantiAc(b: BaglantiSatiri): PortalBaglanti {
    return {
      driver: b.driver, baseUrl: b.base_url, createPath: b.create_path, statusPath: b.status_path, authKind: b.auth_kind,
      authHeader: b.auth_header, secret: b.secret_enc ? decrypt(b.secret_enc, this.key()) : null,
      closedStatuses: b.closed_statuses,
    };
  }

  /** Zamanlayıcı adımı: bekleyen talepleri açar, açılmışları (yoklama açıksa) kapanış için sorar. Döner: işlenen sayı. */
  async tur(_simdi = new Date(), kiraci: string | null = null): Promise<number> {
    let n = 0;
    // Kuyruğa yazma hatasıyla düşen talepler telafi edilir (kuyrugaAl bir kez: ON CONFLICT DO NOTHING)
    for (const a of await this.repo.kuyruksuzAksiyonlar(kiraci)) {
      try {
        await this.kuyrugaAl(a.tenant_id, a.id);
      } catch (e) {
        this.log.warn(`Aksiyon ${a.id} kuyruğa alınamadı: ${(e as Error).message}`);
      }
    }
    const bagCache = new Map<string, BaglantiSatiri | null>();
    for (const t of await this.repo.bekleyenler(kiraci)) {
      try {
        if (!bagCache.has(t.tenant_id)) bagCache.set(t.tenant_id, await this.repo.baglanti(t.tenant_id));
        const b = bagCache.get(t.tenant_id);
        if (!b?.enabled) {
          await this.repo.yoklandi(t.id); // kapalıyken sıra başında kalıp diğer talepleri tıkamasın
          continue;
        }
        const surucu = portalSurucusu(this.baglantiAc(b), this.cfg.get<string>('PORTAL_ALLOWED_TARGETS'));
        if (t.state === 'pending') {
          const bilgi = await this.repo.aksiyonBilgisi(t.action_id);
          if (!bilgi) continue;
          if (bilgi.state === 'done' || bilgi.state === 'cancelled') {
            await this.repo.vazgec(t.id); // gönderim anında da bakılır: kuyrukta beklerken kapanmış olabilir
            continue;
          }
          try {
            const dis = await surucu.ac({
              reference: t.action_id, title: bilgi.title, description: bilgi.description, priority: bilgi.priority,
              dueOn: bilgi.due_on, unitName: bilgi.unit_name, ownerName: bilgi.owner_name, ownerEmail: bilgi.owner_email,
              actionUrl: aksiyonLinki(this.panelUrl(), t.action_id),
              reportUrl: bilgi.survey_id ? raporLinki(this.panelUrl(), bilgi.survey_id) : null,
            });
            await this.repo.gonderildi(t.id, dis);
            n++;
          } catch (e) {
            await this.repo.basarisiz(t.id, (e as Error).message, e instanceof PortalHata && e.kalici, t.attempts);
          }
        } else if (b.poll_enabled && t.external_id) {
          let kapandi: boolean;
          try {
            kapandi = await surucu.kapandiMi(t.external_id);
          } catch (e) {
            await this.repo.yoklamaHatasi(t.id, (e as Error).message, e instanceof PortalHata && e.kalici);
            this.log.warn(`Talep ${t.id}: ${(e as Error).message}`);
            continue;
          }
          if (kapandi) {
            await this.repo.kapat(t.id, t.tenant_id, 'yoklama');
            n++;
          } else await this.repo.yoklandi(t.id, true);
        } else await this.repo.yoklandi(t.id); // yoklama kapalı: webhook gelene kadar sıra başını tutmasın
      } catch (e) {
        this.log.warn(`Talep ${t.id}: ${(e as Error).message}`);
      }
    }
    return n;
  }

  /** Portaldan gelen kapanış bildirimi. İmza: x-portal-signature = "sha256=" + HMAC(ham gövde, webhook anahtarı). */
  async webhook(baglantiId: string, ham: Buffer | undefined, imza: string | undefined, govde: unknown): Promise<void> {
    if (!/^\d{1,18}$/.test(baglantiId)) throw hata.notFound();
    const b = await this.repo.baglantiKimlikle(baglantiId);
    if (!b?.enabled || !b.webhook_secret_enc || !ham) throw hata.notFound();
    const beklenen = createHmac('sha256', decrypt(b.webhook_secret_enc, this.key())).update(ham).digest();
    const gelen = Buffer.from((imza ?? '').replace(/^sha256=/, ''), 'hex');
    if (gelen.length !== beklenen.length || !timingSafeEqual(gelen, beklenen))
      throw new ApiError(HttpStatus.FORBIDDEN, 'WEBHOOK_SIGNATURE');
    const g = govde as { externalId?: unknown; status?: unknown };
    if (typeof g?.externalId !== 'string' && typeof g?.externalId !== 'number') throw new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED');
    if (!durumKapali(b.closed_statuses, g.status)) return; // kapanış dışı durum şimdilik yok sayılır
    const t = await this.repo.talepDisKimlikle(b.tenant_id, String(g.externalId));
    if (t && t.state !== 'closed') await this.repo.kapat(t.id, b.tenant_id, 'webhook');
  }

  /** Sahte portalda "talep portalda kapandı" benzetimi (yalnız sandbox sürücüde). */
  async sandboxKapat(user: SessionUser, actionId: string, ip: string | null): Promise<void> {
    this.ensureSuper(user);
    const b = await this.repo.baglanti(user.tenantId);
    if (b?.driver !== 'sandbox') throw hata.notFound();
    const t = /^\d{1,18}$/.test(actionId) ? await this.repo.talepAksiyonla(actionId) : null;
    // Yalnız portala gerçekten gitmiş talep kapanır; kuyrukta bekleyen/başarısız kayıt "talep yok" sayılır
    if (!t || t.tenant_id !== user.tenantId || t.state !== 'sent') throw hata.notFound();
    await this.repo.kapat(t.id, user.tenantId, 'sahte portal', user.userId);
    await this.repo.transaction((trx) =>
      this.audit.append(trx, { tenantId: user.tenantId, actorId: user.userId, action: 'portal.sandbox_close', subjectType: 'action',
        subjectId: actionId, meta: {}, ip }),
    );
  }
}

/** Adresin kökeni (şema + sunucu + port); çözülemezse adresin kendisi. */
function koken(adres: string | null | undefined): string | null {
  if (!adres) return null;
  try {
    return new URL(adres).origin;
  } catch {
    return adres;
  }
}
