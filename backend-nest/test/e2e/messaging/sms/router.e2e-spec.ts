// SMS yönlendirici: gönderim kurumun Ayarlar → SMS hesabıyla, yeniden başlatmadan.
// Gerçek sağlayıcıya gidilmez: SmsDriverBuilder yerine kaydeden test kurucusu takılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import type { SessionUser } from '../../../../src/modules/auth/repositories/auth.repository.js';
import {
  SMS_DRIVER,
  type SmsDriver,
  type SmsGonderim,
} from '../../../../src/modules/messaging/messaging.types.js';
import { ChannelAccountService } from '../../../../src/modules/messaging/services/channel-account.service.js';
import {
  SmsDriverBuilder,
  type SmsHesabi,
} from '../../../../src/modules/messaging/services/sms-driver.builder.js';
import { SmsRouter } from '../../../../src/modules/messaging/services/sms-router.service.js';
import { SmsSettingsService } from '../../../../src/modules/settings/services/sms-settings.service.js';

/** Hangi hesapla kurulduğunu gidene etiketleyen test kurucusu. */
const kurucu = {
  kurulum: 0,
  giden: [] as { hesap: string; m: SmsGonderim }[],
  ortamHesabi(): SmsHesabi {
    return {
      provider: 'log',
      settings: { apiUrl: '', username: '', sender: 'ANKET', lowBalanceAt: 0 },
      secret: '',
    };
  },
  kur(h: SmsHesabi) {
    this.kurulum++;
    const hesap = h.provider === 'log' ? 'ortam' : `${h.provider}:${h.secret}`;
    return {
      surucu: {
        name: 'test',
        send: async (m: SmsGonderim) => {
          this.giden.push({ hesap, m });
          return { providerMsgId: `p-${this.giden.length}`, segments: 1 };
        },
      },
      bakiye: null,
    };
  },
};

let pool: Pool;
let surucu: SmsDriver;
let router: SmsRouter;
let hesaplar: ChannelAccountService;
let ayarlar: SmsSettingsService;
const kurum: { id: string; user: string }[] = [];

const mesaj = (tenantId?: string): SmsGonderim => ({
  to: '+905551112233',
  text: 'x',
  ref: `r-${Math.random()}`,
  tenantId,
});
const kullanici = (i: number) =>
  ({
    tenantId: kurum[i]!.id,
    userId: kurum[i]!.user,
    isSuperAdmin: true,
    name: 'Admin',
  }) as unknown as SessionUser;
const govde = (secret: string) => ({
  driver: 'iletimerkezi',
  apiUrl: 'https://api.iletimerkezi.com/v1',
  username: 'k',
  sender: 'OZBAG',
  lowBalanceAt: 0,
  secret,
});

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SmsDriverBuilder)
    .useValue(kurucu)
    .compile();
  surucu = modul.get(SMS_DRIVER, { strict: false });
  router = modul.get(SmsRouter, { strict: false });
  hesaplar = modul.get(ChannelAccountService, { strict: false });
  ayarlar = modul.get(SmsSettingsService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  for (const slug of ['e2e-sms-router-a', 'e2e-sms-router-b']) {
    const id = (
      await pool.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ($1, $1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [slug],
      )
    ).rows[0].id as string;
    const user = (
      await pool.query(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1, 'Admin', $2, 'x')
         ON CONFLICT (tenant_id, lower(email)) WHERE email IS NOT NULL DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [id, `${slug}@ozbag.local`],
      )
    ).rows[0].id as string;
    kurum.push({ id, user });
  }
});

beforeEach(async () => {
  await pool.query(
    'DELETE FROM dist.channel_accounts WHERE tenant_id = ANY($1::bigint[])',
    [kurum.map((k) => k.id)],
  );
  for (const k of kurum) router.unut(k.id);
  kurucu.giden = [];
  kurucu.kurulum = 0;
});

afterAll(async () => {
  await pool.end();
});

describe('SMS yönlendirici', () => {
  it('SMS_DRIVER yönlendiricinin kendisi', () => {
    expect(surucu).toBe(router);
  });

  it('hesap yoksa .env yedeğiyle gider, hesap kimliği boş', async () => {
    const s = await surucu.send(mesaj(kurum[0]!.id));
    expect(kurucu.giden.at(-1)?.hesap).toBe('ortam');
    expect(s.accountId).toBeNull();
  });

  it('Ayarlar kaydedilince sonraki gönderim yeni hesapla (yeniden başlatmadan)', async () => {
    await surucu.send(mesaj(kurum[0]!.id)); // önbelleğe ortam yedeği girer
    await ayarlar.save(kullanici(0), govde('anahtar-bir-11112222'), null);
    const s = await surucu.send(mesaj(kurum[0]!.id));
    expect(kurucu.giden.at(-1)?.hesap).toBe(
      'iletimerkezi:anahtar-bir-11112222',
    );
    const id = (await hesaplar.acik(kurum[0]!.id, 'sms'))!.id;
    expect(s.accountId).toBe(id);

    await ayarlar.save(kullanici(0), govde('anahtar-iki-33334444'), null);
    await surucu.send(mesaj(kurum[0]!.id));
    expect(kurucu.giden.at(-1)?.hesap).toBe(
      'iletimerkezi:anahtar-iki-33334444',
    );
  });

  it('sürücü kurum başına önbellekte: her mesajda yeniden kurulmaz', async () => {
    await ayarlar.save(kullanici(0), govde('anahtar-bir-11112222'), null);
    for (let i = 0; i < 5; i++) await surucu.send(mesaj(kurum[0]!.id));
    expect(kurucu.kurulum).toBe(1);
  });

  it('her kurum kendi hesabıyla gönderir', async () => {
    await ayarlar.save(kullanici(0), govde('a-kurumu-anahtari-1'), null);
    await ayarlar.save(kullanici(1), govde('b-kurumu-anahtari-2'), null);
    await surucu.send(mesaj(kurum[1]!.id));
    await surucu.send(mesaj(kurum[0]!.id));
    await surucu.send(mesaj());
    expect(kurucu.giden.map((g) => g.hesap)).toEqual([
      'iletimerkezi:b-kurumu-anahtari-2',
      'iletimerkezi:a-kurumu-anahtari-1',
      'ortam',
    ]);
  });

  it('sahte sürücü seçilince hesap kimliği yazılmaz', async () => {
    await ayarlar.save(
      kullanici(0),
      { ...govde(''), driver: 'log', apiUrl: '', username: '' },
      null,
    );
    const s = await surucu.send(mesaj(kurum[0]!.id));
    expect(s.accountId).toBeNull();
  });
});
