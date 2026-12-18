// Rol kaldırma ile davet yazımı aynı anda çalışırken kişi satırı kilidinin tutarlılığı.
//
// Kural: o rolle davet/cevap üretilmiş kişiden rol çıkarılamaz (people.service rolCikarmaKurali).
// Kişi güncellemesi FOR UPDATE, davet yazımı (elle gönderim + otomatik kural) FOR SHARE ile kilitler.
// Davet tarafı gerçek repository koduyla (insertWave, plan), rol kaldırma gerçek uçla (PUT) çalışır.
import { describe, expect, it } from 'vitest';
import {
  bekletilenDavet,
  davetYaz,
  dalgalar,
  durum,
  giris,
  kilitBekleyen,
  kisiAc,
  ortamiKur,
  otomatikDavetYaz,
  pool,
  rolKaldir,
} from './ortam.js';

ortamiKur('roles-race');

describe('rol kaldırma ile davet aynı anda', () => {
  it('elle davet önce kilitlerse: rol kaldırma bekler, sonra daveti görüp reddeder (422 inUse)', async () => {
    const oturum = await giris();
    const k = await kisiAc(oturum);

    const davet = bekletilenDavet((trx) => davetYaz(trx, k.id));
    await davet.hazir; // davet yazıldı, commit edilmedi
    const put = rolKaldir(oturum, k);
    await kilitBekleyen(1); // güncelleme kişi kilidinde bekliyor
    davet.birak();
    await davet.bitti;

    const res = await put;
    expect(res.status).toBe(422);
    expect(res.body.fields).toEqual({ roles: 'inUse' });
    const d = await durum(k.id);
    expect(d.snap).toEqual(['employee']);
    expect(d.roller.sort()).toEqual(['customer', 'employee']);
    expect(d.tutarli).toBe(true);
  });

  it('otomatik davet önce kilitlerse: aynı şekilde reddedilir', async () => {
    const oturum = await giris();
    const k = await kisiAc(oturum);

    const davet = bekletilenDavet((trx) => otomatikDavetYaz(trx, k.id));
    await davet.hazir;
    const put = rolKaldir(oturum, k);
    await kilitBekleyen(1);
    davet.birak();
    await davet.bitti;

    const res = await put;
    expect(res.status).toBe(422);
    const d = await durum(k.id);
    expect(d.snap).toEqual(['employee']);
    expect(d.tutarli).toBe(true);
  });

  it('rol kaldırma önce kilitlerse: davet onu bekler ve yeni rolü yazar', async () => {
    const oturum = await giris();
    const k = await kisiAc(oturum);

    // Kişiyi kısa süre başka bir yazar tutar; önce güncelleme, sonra davet sıraya girer
    const tutan = await pool.connect();
    try {
      await tutan.query('BEGIN');
      await tutan.query(
        'SELECT 1 FROM people.persons WHERE id = $1 FOR UPDATE',
        [k.id],
      );
      const put = rolKaldir(oturum, k);
      await kilitBekleyen(1);
      const davet = dalgalar.transaction((trx) => davetYaz(trx, k.id));
      await kilitBekleyen(2);
      await tutan.query('ROLLBACK');

      const res = await put;
      await davet;
      expect(res.status).toBe(200);
      const d = await durum(k.id);
      expect(d.roller).toEqual(['customer']);
      expect(d.snap).toEqual(['customer']);
      expect(d.tutarli).toBe(true);
    } finally {
      tutan.release();
    }
  });

  it('serbest yarış: 20 turda hiç tutarsızlık yok', async () => {
    const oturum = await giris();
    const sonuc = { tutarsiz: 0, kaldirildi: 0, reddedildi: 0, diger: 0 };
    for (let i = 0; i < 20; i++) {
      const k = await kisiAc(oturum);
      const davet = (async () => {
        await new Promise((r) => setTimeout(r, Math.random() * 15));
        await dalgalar.transaction((trx) => davetYaz(trx, k.id));
      })();
      const [res] = await Promise.all([rolKaldir(oturum, k), davet]);
      if (res.status === 200) sonuc.kaldirildi++;
      else if (res.status === 422) sonuc.reddedildi++;
      else sonuc.diger++;
      if (!(await durum(k.id)).tutarli) sonuc.tutarsiz++;
    }
    expect(sonuc.tutarsiz).toBe(0);
    expect(sonuc.diger).toBe(0);
  }, 60_000);
});
