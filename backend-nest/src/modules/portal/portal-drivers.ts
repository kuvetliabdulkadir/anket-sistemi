// Portal sürücüleri. Sandbox: sahte portal (talep kimliği üretir, hiçbir yere bağlanmaz; kapanışı yönetici ekranından
// ya da webhook ucuna sahte çağrıyla verilir). Http: genel REST — POST create_path {…talep}, yanıt {id};
// GET status_path ({id} yerine talep kimliği), yanıt {status}.
import { randomUUID } from 'node:crypto';
import { integrationHttp, IntegrationTargetError } from '../../common/security/integration-http.js';
import {
  durumKapali,
  PortalHata,
  type PortalBaglanti,
  type PortalDriver,
  type PortalTalep,
} from './portal-driver.js';

export class SandboxPortalDriver implements PortalDriver {
  async ac(): Promise<string> {
    return `SAHTE-${randomUUID().slice(0, 8)}`;
  }
  async kapandiMi(): Promise<boolean> {
    return false; // sahte portalda kapanış dışarıdan (webhook / yönetici) gelir
  }
}

export class HttpPortalDriver implements PortalDriver {
  constructor(private readonly b: PortalBaglanti, private readonly izinler: string | undefined) {}
  private basliklar(): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
    if (this.b.authKind === 'bearer' && this.b.secret) h.authorization = `Bearer ${this.b.secret}`;
    if (this.b.authKind === 'header' && this.b.secret && this.b.authHeader) h[this.b.authHeader] = this.b.secret;
    return h;
  }
  private async iste(yol: string, init: RequestInit): Promise<unknown> {
    if (!this.b.baseUrl) throw new PortalHata('Portal adresi yok', true);
    try {
      return await integrationHttp(this.b.baseUrl, yol, this.izinler,
        { ...init, headers: this.basliklar(), signal: AbortSignal.timeout(10_000) }, async (r) => {
          if (!r.ok) throw new PortalHata(`Portal ${r.status} döndü`, r.status >= 400 && r.status < 500 && r.status !== 429);
          return r.json().catch(() => ({}));
        });
    } catch (e) {
      if (e instanceof PortalHata) throw e;
      if (e instanceof IntegrationTargetError) throw new PortalHata(e.message, true);
      throw new PortalHata(`Bağlantı hatası: ${(e as Error).message}`, false);
    }
  }

  async ac(t: PortalTalep): Promise<string> {
    const g = (await this.iste(this.b.createPath, { method: 'POST', body: JSON.stringify(t) })) as { id?: unknown };
    if (typeof g.id !== 'string' && typeof g.id !== 'number') throw new PortalHata('Portal yanıtında talep kimliği (id) yok', true);
    return String(g.id);
  }
  async kapandiMi(externalId: string): Promise<boolean> {
    const yol = this.b.statusPath.replace('{id}', encodeURIComponent(externalId));
    const g = (await this.iste(yol, { method: 'GET' })) as { status?: unknown };
    return durumKapali(this.b.closedStatuses, g.status);
  }
}

export function portalSurucusu(b: PortalBaglanti, izinler: string | undefined): PortalDriver {
  return b.driver === 'http' ? new HttpPortalDriver(b, izinler) : new SandboxPortalDriver();
}
