// SMS teslim raporu birim testleri: iletilemedi (hat kapalı / çekmiyor) → sıradaki kanala otomatik geçiş.
import { describe, expect, it, vi } from 'vitest';
import type { DeliveryReportRepository } from '../repositories/delivery-report.repository.js';
import type { ChannelAccountService } from './channel-account.service.js';
import { DeliveryReportService } from './delivery-report.service.js';
import type { MessageWorkerService } from './message-worker.service.js';
import type { SmsDriverBuilder } from './sms-driver.builder.js';

function kur(o: {
  durum: 'delivered' | 'failed' | null;
  yazSonuc?: boolean;
}) {
  const repo = {
    al: vi.fn(async () => [
      {
        id: '101',
        provider_msg_id: 'im-1',
        invitation_id: '55',
        account_id: '7',
        tenant_id: '1',
      },
    ]),
    yaz: vi.fn(async () => o.yazSonuc ?? true),
  } as unknown as DeliveryReportRepository;

  const hesaplar = {
    acik: vi.fn(async () => ({
      id: '7',
      provider: 'iletimerkezi',
      settings: {},
      secret: 's',
    })),
  } as unknown as ChannelAccountService;

  const builder = {
    kur: vi.fn(() => ({
      rapor: vi.fn(async () => o.durum),
    })),
  } as unknown as SmsDriverBuilder;

  const worker = {
    sonradanBasarisiz: vi.fn(async () => undefined),
  } as unknown as MessageWorkerService;

  const service = new DeliveryReportService(repo, hesaplar, builder, worker);
  return { service, repo, worker };
}

describe('DeliveryReportService', () => {
  it('SMS iletilemedi (failed) gelince sıradaki kanala geçiş için sonradanBasarisiz çağrılır', async () => {
    const { service, worker } = kur({ durum: 'failed', yazSonuc: true });
    expect(await service.tur(100, '1')).toEqual({
      asked: 1,
      delivered: 0,
      undelivered: 1,
    });
    expect(worker.sonradanBasarisiz).toHaveBeenCalledWith('101', 'undelivered');
  });

  it('SMS iletildi (delivered) ise yedek kanal tetiklenmez', async () => {
    const { service, worker } = kur({ durum: 'delivered', yazSonuc: true });
    expect(await service.tur(100, '1')).toEqual({
      asked: 1,
      delivered: 1,
      undelivered: 0,
    });
    expect(worker.sonradanBasarisiz).not.toHaveBeenCalled();
  });

  it('yedek kanala geçiş hata verirse tur yarıda kalmaz, sayaçlar doğru döner', async () => {
    const { service, worker } = kur({ durum: 'failed', yazSonuc: true });
    vi.mocked(worker.sonradanBasarisiz).mockRejectedValueOnce(new Error('veritabanı kesintisi'));
    expect(await service.tur(100, '1')).toEqual({ asked: 1, delivered: 0, undelivered: 1 });
  });

  it('durum zaten güncellenmişse (yaz=false) tekrar yedek kanal tetiklenmez', async () => {
    const { service, worker } = kur({ durum: 'failed', yazSonuc: false });
    await service.tur(100, '1');
    expect(worker.sonradanBasarisiz).not.toHaveBeenCalled();
  });
});
