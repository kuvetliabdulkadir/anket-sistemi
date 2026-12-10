// Kanal hesapları (Faz 5 / 5.1, K2, göç 045): şifreli sağlayıcı bilgileri.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ChannelAccountService } from '../../../src/modules/messaging/services/channel-account.service.js';

let pool: Pool;
let hesaplar: ChannelAccountService;
let tenantId: string;
let userId: string;

const GIZLI = 'ik-anahtar-0123456789-7731';

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  hesaplar = modul.get(ChannelAccountService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  tenantId = (
    await pool.query(
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kanal','e2e-channel-accounts')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
  ).rows[0].id;
  userId = (
    await pool.query(
      `INSERT INTO iam.users (tenant_id, name, email, password)
       VALUES ($1, 'Kanal Yönetici', 'e2e-kanal@ozbag.local', 'x')
       ON CONFLICT (tenant_id, lower(email)) WHERE email IS NOT NULL DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).rows[0].id;
});

beforeEach(async () => {
  await pool.query('DELETE FROM dist.channel_accounts WHERE tenant_id = $1', [
    tenantId,
  ]);
});

afterAll(async () => {
  await pool.end();
});

const kaydet = (
  o: Partial<Parameters<ChannelAccountService['kaydet']>[0]> = {},
) =>
  hesaplar.kaydet({
    tenantId,
    kanal: 'sms',
    provider: 'iletimerkezi',
    settings: { sender: 'OZBAG', lowBalanceAt: 2000 },
    secret: GIZLI,
    userId,
    ...o,
  });

describe('kanal hesabı (K2)', () => {
  it('ilk kayıtta gizli değer zorunlu', async () => {
    await expect(kaydet({ secret: '  ' })).rejects.toMatchObject({
      response: { code: 'VALIDATION', fields: { secret: 'required' } },
    });
  });

  it('gizli değer şifreli saklanır, görünümde yok; yalnız son 4 hane', async () => {
    const g = await kaydet();
    expect(g).toMatchObject({
      provider: 'iletimerkezi',
      secretSet: true,
      secretLast4: '7731',
      settings: { sender: 'OZBAG', lowBalanceAt: 2000 },
    });
    expect(JSON.stringify(g)).not.toContain(GIZLI);
    const ham = (
      await pool.query(
        'SELECT credentials_enc FROM dist.channel_accounts WHERE tenant_id = $1',
        [tenantId],
      )
    ).rows[0].credentials_enc as Buffer;
    expect(ham.toString('latin1')).not.toContain('ik-anahtar');
    expect((await hesaplar.acik(tenantId, 'sms'))?.secret).toBe(GIZLI);
  });

  it('boş gizli değer eskisini korur, ayarlar değişir', async () => {
    await kaydet();
    const g = await kaydet({ secret: '', settings: { sender: 'YENI' } });
    expect(g.secretLast4).toBe('7731');
    expect(g.settings).toEqual({ sender: 'YENI' });
    expect((await hesaplar.acik(tenantId, 'sms'))?.secret).toBe(GIZLI);
  });

  it('sağlayıcı değişince gizli değer zorunlu; değişince eski durum ve bakiye silinir', async () => {
    await kaydet();
    const h = (await hesaplar.acik(tenantId, 'sms'))!;
    await hesaplar.durum(h.id, null);
    await hesaplar.bakiye(h.id, 1250);
    expect((await hesaplar.gorunumu(tenantId, 'sms'))?.balance).toBe(1250);

    await expect(
      kaydet({ provider: 'baska', secret: '' }),
    ).rejects.toMatchObject({
      response: { fields: { secret: 'required' } },
    });
    const g = await kaydet({
      provider: 'baska',
      secret: 'yeni-anahtar-99998888',
    });
    expect(g).toMatchObject({
      provider: 'baska',
      secretLast4: '8888',
      balance: null,
      balanceAt: null,
      lastSuccessAt: null,
    });
  });

  it('aynı sağlayıcıda yalnız ayar değişince durum ve bakiye kalır', async () => {
    await kaydet();
    const h = (await hesaplar.acik(tenantId, 'sms'))!;
    await hesaplar.bakiye(h.id, 40);
    expect((await kaydet({ secret: '' })).balance).toBe(40);
  });

  it('kısa gizli değerin son 4 hanesi saklanmaz', async () => {
    expect((await kaydet({ secret: 'abc12' })).secretLast4).toBeNull();
  });

  it('hata kodu yazılır, başarıda silinir ve zaman tazelenir', async () => {
    await kaydet();
    const h = (await hesaplar.acik(tenantId, 'sms'))!;
    await hesaplar.durum(h.id, 'AUTH_FAILED');
    expect((await hesaplar.gorunumu(tenantId, 'sms'))?.lastErrorCode).toBe(
      'AUTH_FAILED',
    );
    await hesaplar.durum(h.id, null);
    const g = (await hesaplar.gorunumu(tenantId, 'sms'))!;
    expect(g.lastErrorCode).toBeNull();
    expect(g.lastSuccessAt).not.toBeNull();
  });

  it('e-posta ve WhatsApp hesapları SMS hesabından ayrı', async () => {
    await kaydet();
    await kaydet({
      kanal: 'email',
      provider: 'smtp',
      settings: { host: 'smtp.ornek.local' },
      secret: 'smtp-parola-1234',
    });
    expect((await hesaplar.gorunumu(tenantId, 'email'))?.provider).toBe('smtp');
    expect(await hesaplar.gorunumu(tenantId, 'whatsapp')).toBeNull();
    expect((await hesaplar.acik(tenantId, 'sms'))?.secret).toBe(GIZLI);
  });

  it('kısıtlar: ayar nesne olmalı, bakiye zamanıyla birlikte', async () => {
    await kaydet();
    await expect(
      pool.query(
        `UPDATE dist.channel_accounts SET settings = '[]' WHERE tenant_id = $1`,
        [tenantId],
      ),
    ).rejects.toThrow(/channel_accounts_settings_obj/);
    await expect(
      pool.query(
        `UPDATE dist.channel_accounts SET balance = 5 WHERE tenant_id = $1`,
        [tenantId],
      ),
    ).rejects.toThrow(/channel_accounts_balance_pair/);
  });
});
