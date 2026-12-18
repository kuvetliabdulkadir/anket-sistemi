// Aksiyon paylaşım bağlantısı: OTP gönderimi ve doğrulaması (eşzamanlılık dahil), hız sınırı.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionShareRepository } from '../../../../../src/modules/actions/repositories/action-share.repository.js';
import { MailService } from '../../../../../src/modules/mail/services/mail.service.js';
import {
  ortamiKur,
  ac,
  app,
  bildirim,
  hizSiniri,
  kurucu,
  paylasimHizSiniri,
  sunucu,
  ADMIN,
  PAROLA,
} from './ortam.js';

ortamiKur('share');

beforeEach(() => {
  kurucu.giden = [];
});

describe('aksiyon paylaşım bağlantısı ve OTP', () => {
  const otpYoluAc = async () => {
    paylasimHizSiniri.sifirla();
    const aksiyon = await ac();
    await bildirim.sonPosta;
    const token = kurucu.giden[0]?.text.match(/\/a\/([A-Za-z0-9_-]{16,})/)?.[1];
    expect(token).toBeDefined();
    const yol = `/api/public/actions/${token}`;
    await sunucu
      .get(yol)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          status: 'ok',
          action: { id: aksiyon.id },
        });
      });
    return { aksiyon, yol };
  };

  it('OTP postası gönderilemezse hemen tekrar istenir ve gelen kod doğrulanır', async () => {
    const { aksiyon, yol } = await otpYoluAc();
    kurucu.giden = [];
    kurucu.kapali = true;
    try {
      await sunucu.post(`${yol}/otp/request`).expect(500);
      expect(kurucu.giden).toHaveLength(0);
    } finally {
      kurucu.kapali = false;
    }

    const tekrar = await sunucu.post(`${yol}/otp/request`).expect(201);
    expect(tekrar.body.cooldown).toBeUndefined();
    expect(kurucu.giden).toHaveLength(1);
    const kod = kurucu.giden[0]?.text.match(/doğrulama kodunuz: (\d{6})/)?.[1];
    expect(kod).toBeDefined();
    await sunucu
      .post(`${yol}/otp/verify`)
      .send({ code: kod })
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          status: 'ok',
          action: { id: aksiyon.id },
        });
      });
  });

  it('eşzamanlı OTP istemede gönderim tamamlanana kadar yalnız ilk istek posta yollar', async () => {
    const { aksiyon, yol } = await otpYoluAc();
    kurucu.giden = [];
    const depo = app.get(ActionShareRepository);
    const ayir = depo.otpGonderiminiAyir.bind(depo);
    let ayirmayaIzinVer!: () => void;
    const ikiIstekHazir = new Promise<void>((resolve) => {
      ayirmayaIzinVer = resolve;
    });
    let hazirIstek = 0;
    // İki istek de aynı gönderim hakkı için gerçek PostgreSQL güncellemesine ulaşır.
    const ayirmaCasusu = vi
      .spyOn(depo, 'otpGonderiminiAyir')
      .mockImplementation(async (...args) => {
        hazirIstek += 1;
        if (hazirIstek === 2) ayirmayaIzinVer();
        await ikiIstekHazir;
        return ayir(...args);
      });

    const posta = app.get(MailService);
    const gonder = posta.send.bind(posta);
    let postayaIzinVer!: () => void;
    const devam = new Promise<void>((resolve) => {
      postayaIzinVer = resolve;
    });
    const postaCasusu = vi
      .spyOn(posta, 'send')
      .mockImplementation(async (m) => {
        await devam;
        return gonder(m);
      });

    const iste = () =>
      sunucu
        .post(`${yol}/otp/request`)
        .timeout(4_000)
        .then((res) => res);
    const istekler = [iste(), iste()];
    try {
      const reddedilen = await Promise.race(istekler);
      expect(ayirmaCasusu).toHaveBeenCalledTimes(2);
      expect(reddedilen.status).toBe(409);
      expect(reddedilen.body.code).toBe('OTP_SEND_IN_PROGRESS');
    } finally {
      ayirmayaIzinVer();
      postayaIzinVer();
      await Promise.allSettled(istekler);
      ayirmaCasusu.mockRestore();
      postaCasusu.mockRestore();
    }

    const sonuclar = await Promise.all(istekler);
    expect(sonuclar.map((res) => res.status).sort()).toEqual([201, 409]);
    const tekrar = await sunucu.post(`${yol}/otp/request`).expect(201);
    expect(tekrar.body.cooldown).toBe(true);
    expect(kurucu.giden).toHaveLength(1);
    const kod = kurucu.giden[0]?.text.match(/doğrulama kodunuz: (\d{6})/)?.[1];
    expect(kod).toBeDefined();
    await sunucu
      .post(`${yol}/otp/verify`)
      .send({ code: kod })
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          status: 'ok',
          action: { id: aksiyon.id },
        });
      });
  });

  it('aynı OTP eşzamanlı doğrulandığında PostgreSQL yalnızca bir cihazı yetkilendirir', async () => {
    const { aksiyon, yol } = await otpYoluAc();
    await sunucu.post(`${yol}/otp/request`).expect(201);
    const kod = kurucu.giden
      .at(-1)
      ?.text.match(/doğrulama kodunuz: (\d{6})/)?.[1];
    expect(kod).toBeDefined();

    const depo = app.get(ActionShareRepository);
    const tuket = depo.otpTemizleVeBagla.bind(depo);
    let yazmayaBasla!: () => void;
    const ikiIstekHazir = new Promise<void>((resolve) => {
      yazmayaBasla = resolve;
    });
    let hazirIstek = 0;
    // İki istek de kodu okuduktan sonra gerçek PostgreSQL güncellemesine ilerler.
    const casus = vi
      .spyOn(depo, 'otpTemizleVeBagla')
      .mockImplementation(async (...args) => {
        hazirIstek += 1;
        if (hazirIstek === 2) yazmayaBasla();
        await ikiIstekHazir;
        return tuket(...args);
      });

    try {
      const dogrula = () =>
        sunucu.post(`${yol}/otp/verify`).send({ code: kod }).timeout(5_000);
      const sonuclar = await Promise.all([dogrula(), dogrula()]);
      expect(casus).toHaveBeenCalledTimes(2);
      expect(sonuclar.map((res) => res.status).sort()).toEqual([201, 400]);

      const kazanan = sonuclar.find((res) => res.status === 201)!;
      const reddedilen = sonuclar.find((res) => res.status === 400)!;
      expect(kazanan.body).toMatchObject({
        status: 'ok',
        action: { id: aksiyon.id },
      });
      expect(reddedilen.body).toMatchObject({ code: 'OTP_EXPIRED' });
      expect(reddedilen.headers['set-cookie']).toBeUndefined();

      const baslik = kazanan.headers['set-cookie'];
      const cerezler = Array.isArray(baslik) ? baslik : baslik ? [baslik] : [];
      const cihazCerezi = cerezler
        .find((satir) => satir.startsWith('act_dev='))
        ?.split(';')[0];
      expect(cihazCerezi).toBeDefined();
      await sunucu
        .get(yol)
        .set('Cookie', cihazCerezi!)
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            status: 'ok',
            action: { id: aksiyon.id },
          });
        });
    } finally {
      yazmayaBasla();
      casus.mockRestore();
      paylasimHizSiniri.sifirla();
    }
  });

  it('paylaşım uçları 30 istekten sonra 429 RATE_LIMITED döner ve giriş sayacını etkilemez', async () => {
    paylasimHizSiniri.sifirla();
    hizSiniri.sifirla();
    try {
      const sahteToken = 'x'.repeat(32);
      for (let i = 0; i < 30; i++) {
        await sunucu.get(`/api/public/actions/${sahteToken}`).expect(404);
      }
      const sinir = await sunucu
        .get(`/api/public/actions/${sahteToken}`)
        .expect(429);
      expect(sinir.body).toMatchObject({ code: 'RATE_LIMITED' });
      // Paylaşım hız sınırı dolmuşken giriş ucu kendi sayacını kullandığı için 200 döner.
      await sunucu
        .post('/api/auth/login')
        .send({ email: ADMIN, password: PAROLA })
        .expect(200);
    } finally {
      paylasimHizSiniri.sifirla();
      hizSiniri.sifirla();
    }
  });
});
