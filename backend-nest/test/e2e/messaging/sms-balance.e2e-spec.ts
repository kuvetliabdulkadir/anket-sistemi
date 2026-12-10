// SMS bakiyesi (Faz 5 / 5.4, K4): pano ve Ayarlar aynı değeri görür; sağlayıcıya 5 dk'da bir sorulur.
// Gerçek sağlayıcıya gidilmez: SmsDriverBuilder yerine sorgu sayan test kurucusu takılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import type { SessionUser } from '../../../src/modules/auth/repositories/auth.repository.js';
import { DashboardService } from '../../../src/modules/dashboard/services/dashboard.service.js';
import { SmsBalanceService } from '../../../src/modules/messaging/services/sms-balance.service.js';
import {
  SmsDriverBuilder,
  type BakiyeSonucu,
  type SmsHesabi,
} from '../../../src/modules/messaging/services/sms-driver.builder.js';
import { SmsSettingsService } from '../../../src/modules/settings/services/sms-settings.service.js';

const kurucu = {
  sorgu: 0,
  sonuc: { ok: true, sms: 1250 } as BakiyeSonucu,
  ortamHesabi(): SmsHesabi {
    return {
      provider: 'log',
      settings: { apiUrl: '', username: '', sender: 'ANKET', lowBalanceAt: 0 },
      secret: '',
    };
  },
  kur(h: SmsHesabi) {
    return {
      surucu: {
        name: 'test',
        send: async () => ({ providerMsgId: 'x', segments: 1 }),
      },
      bakiye:
        h.provider === 'log'
          ? null
          : async () => {
              this.sorgu++;
              return this.sonuc;
            },
    };
  },
};

let pool: Pool;
let pano: DashboardService;
let ayarlar: SmsSettingsService;
let bakiye: SmsBalanceService;
let tenantId: string;
let user: SessionUser;

const govde = (o: Record<string, unknown> = {}) => ({
  driver: 'iletimerkezi',
  apiUrl: 'https://api.iletimerkezi.com/v1',
  username: 'k',
  sender: 'OZBAG',
  lowBalanceAt: 2000,
  secret: 'bakiye-anahtari-12345678',
  ...o,
});

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SmsDriverBuilder)
    .useValue(kurucu)
    .compile();
  pano = modul.get(DashboardService, { strict: false });
  ayarlar = modul.get(SmsSettingsService, { strict: false });
  bakiye = modul.get(SmsBalanceService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  tenantId = (
    await pool.query(
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Bakiye','e2e-sms-balance')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
  ).rows[0].id;
  const userId = (
    await pool.query(
      `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
       VALUES ($1, 'Admin', 'e2e-bakiye@ozbag.local', 'x', true)
       ON CONFLICT (tenant_id, lower(email)) WHERE email IS NOT NULL DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).rows[0].id;
  user = {
    tenantId,
    userId,
    isSuperAdmin: true,
    name: 'Admin',
  } as unknown as SessionUser;
});

beforeEach(async () => {
  await pool.query('DELETE FROM dist.channel_accounts WHERE tenant_id = $1', [
    tenantId,
  ]);
  bakiye.unut(tenantId);
  kurucu.sorgu = 0;
  kurucu.sonuc = { ok: true, sms: 1250 };
});

afterAll(async () => {
  await pool.end();
});

describe('SMS bakiyesi (5.4)', () => {
  it('bakiye vermeyen sürücüde pano "bilinmiyor"', async () => {
    expect(await pano.system(user)).toMatchObject({
      smsBalance: null,
      smsLow: false,
    });
    expect(kurucu.sorgu).toBe(0);
  });

  it('panoda gerçek bakiye; eşik altındaysa uyarı', async () => {
    await ayarlar.save(user, govde(), null);
    expect(await pano.system(user)).toMatchObject({
      smsBalance: 1250,
      smsLow: true,
    });
    await ayarlar.save(user, govde({ secret: '', lowBalanceAt: 1000 }), null);
    expect(await pano.system(user)).toMatchObject({
      smsBalance: 1250,
      smsLow: false,
    });
  });

  it('pano 5 dk içinde sağlayıcıya yeniden sormaz; Ayarlar "Yenile" her zaman sorar', async () => {
    await ayarlar.save(user, govde(), null);
    await pano.system(user);
    await pano.system(user);
    await pano.system(user);
    expect(kurucu.sorgu).toBe(1);
    await ayarlar.status(user);
    expect(kurucu.sorgu).toBe(2);
  });

  it('Ayarlar yenilenince pano yeni değeri görür; değer hesaba da yazılır', async () => {
    await ayarlar.save(user, govde(), null);
    await pano.system(user);
    kurucu.sonuc = { ok: true, sms: 90 };
    expect((await ayarlar.status(user)).balance).toBe(90);
    expect((await pano.system(user)).smsBalance).toBe(90);
    const r = (
      await pool.query(
        'SELECT balance FROM dist.channel_accounts WHERE tenant_id=$1',
        [tenantId],
      )
    ).rows[0];
    expect(r.balance).toBe(90);
  });

  it('bağlantı hatasında bakiye bilinmiyor, uyarı yok; hata kodu Ayarlar durumunda', async () => {
    await ayarlar.save(user, govde(), null);
    kurucu.sonuc = { ok: false, errorCode: 'AUTH_FAILED' };
    expect(await pano.system(user)).toMatchObject({
      smsBalance: null,
      smsLow: false,
    });
    expect(await ayarlar.status(user)).toMatchObject({
      connected: false,
      errorCode: 'AUTH_FAILED',
    });
  });

  it('ayar kaydedilince önbellek silinir (eski hesabın bakiyesi gösterilmez)', async () => {
    await ayarlar.save(user, govde(), null);
    await pano.system(user);
    kurucu.sonuc = { ok: true, sms: 7 };
    await ayarlar.save(user, govde({ secret: 'yeni-anahtar-87654321' }), null);
    expect((await pano.system(user)).smsBalance).toBe(7);
  });
});
