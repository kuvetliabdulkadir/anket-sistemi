// Aynı anda tek cihaz kilidi (Faz 3 / 3.9b). Sözleşme: fill.ts (acquireLease, heartbeat).
//
// Kilit cihaz OTURUMUNA bağlıdır (sekmeye değil): aynı telefonda sayfa yenilenince ya da ikinci
// sekme açılınca kilit yine bu cihazdadır. Devralma (3.10) kilidi yeni cihaza verir; eski cihazın
// bir sonraki yenilemesi 409 LEASE_LOST alır → uygulama "Anket başka bir cihaza taşındı" (K16).
// Gönderimde "tek cihaz" kapalıysa kilit hep verilir.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import { FillRepository } from '../repositories/fill.repository.js';
import { FillAuthService } from './fill-auth.service.js';

const hatalar = {
  held: () => new ApiError(HttpStatus.CONFLICT, 'LEASE_HELD'),
  lost: () => new ApiError(HttpStatus.CONFLICT, 'LEASE_LOST'),
};

@Injectable()
export class FillLeaseService {
  constructor(
    private readonly auth: FillAuthService,
    private readonly repo: FillRepository,
  ) {}

  /** Kilidi alır; kimliği cihaz oturumunun kimliğidir. */
  async acquire(token: string, cerez: unknown): Promise<{ leaseId: string }> {
    const { davet, oturumId } = await this.auth.yetki(token, cerez);
    const ok = await this.repo.takeLease(
      davet.invitation_id,
      oturumId,
      !davet.single_device,
    );
    if (!ok) throw hatalar.held();
    return { leaseId: oturumId };
  }

  async heartbeat(
    token: string,
    cerez: unknown,
    leaseId: string,
  ): Promise<void> {
    const { davet, oturumId } = await this.auth.yetki(token, cerez);
    if (leaseId !== oturumId) throw hatalar.lost();
    if (
      !(await this.repo.renewLease(davet.invitation_id, oturumId)) &&
      davet.single_device
    )
      throw hatalar.lost();
  }
}
