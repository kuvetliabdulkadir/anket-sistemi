// Portal sürücüleri. Sandbox: sahte portal (talep kimliği üretir, hiçbir yere bağlanmaz; kapanışı yönetici ekranından
// ya da webhook ucuna sahte çağrıyla verilir). Http: genel REST — POST create_path {…talep}, yanıt {id};
// GET status_path ({id} yerine talep kimliği), yanıt {status}.
import { randomUUID } from 'node:crypto';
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
  constructor(private readonly b: PortalBaglanti) {}

  private url(yol: string): string {
    return `${(this.b.baseUrl ?? '').replace(/\/+$/, '')}${yol.startsWith('/') ? '' : '/'}${yol}`;
  }
  private basliklar(): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
    if (this.b.authKind === 'bearer' && this.b.secret) h.authorization = `Bearer ${this.b.secret}`;
    if (this.b.authKind === 'header' && this.b.secret && this.b.authHeader) h[this.b.authHeader] = this.b.secret;
    return h;
  }
  private async iste(url: string, init: RequestInit): Promise<unknown> {
    if (!this.b.baseUrl) throw new PortalHata('Portal adresi yok', true);
    let r: Response;
    try {
      // Yönlendirme izlenmez: anahtar başlığı başka adrese taşınmasın.
      r = await fetch(url, { ...init, headers: this.basliklar(), signal: AbortSignal.timeout(10_000), redirect: 'error' });
    } catch (e) {
      throw new PortalHata(`Bağlantı hatası: ${(e as Error).message}`, false);
    }
    if (!r.ok) throw new PortalHata(`Portal ${r.status} döndü`, r.status >= 400 && r.status < 500 && r.status !== 429);
    return r.json().catch(() => ({}));
  }

  async ac(t: PortalTalep): Promise<string> {
    const g = (await this.iste(this.url(this.b.createPath), { method: 'POST', body: JSON.stringify(t) })) as { id?: unknown };
    if (typeof g.id !== 'string' && typeof g.id !== 'number') throw new PortalHata('Portal yanıtında talep kimliği (id) yok', true);
    return String(g.id);
  }
  async kapandiMi(externalId: string): Promise<boolean> {
    const yol = this.b.statusPath.replace('{id}', encodeURIComponent(externalId));
    const g = (await this.iste(this.url(yol), { method: 'GET' })) as { status?: unknown };
    return durumKapali(this.b.closedStatuses, g.status);
  }
}

export function portalSurucusu(b: PortalBaglanti): PortalDriver {
  return b.driver === 'http' ? new HttpPortalDriver(b) : new SandboxPortalDriver();
}
