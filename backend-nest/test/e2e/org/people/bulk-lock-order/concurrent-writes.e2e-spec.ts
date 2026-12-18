// Toplu işlemin (POST /api/people/bulk) gönderim, Excel aktarımı ve ikinci toplu işlemle
// aynı anda çalışırken kilitlenmediğini (deadlock, 40P01) doğrular. Seçim ters ID sırasıyla gönderilir.
import { describe, expect, it } from 'vitest';
import {
  aktar,
  aktarimHazirla,
  durumSifirla,
  gonder,
  grupId,
  ikinciBirimId,
  KISI,
  oturum2,
  ortamiKur,
  pool,
  tenantId,
  toplu,
  yaris,
} from './ortam.js';

ortamiKur('bulk-lock');

describe('toplu işlem ile gönderim / Excel aktarımı aynı anda', () => {
  it('pasife al + gönderim: kilitlenme yok', async () => {
    const hatalar = await yaris(
      durumSifirla,
      () => toplu('deactivate'),
      gonder,
    );
    expect(hatalar).toEqual([]);
    const pasif = await pool.query(
      `SELECT count(*)::int AS n FROM people.persons WHERE tenant_id = $1 AND status = 'passive'`,
      [tenantId],
    );
    expect(pasif.rows[0].n).toBe(KISI);
  }, 120_000);

  it('birim değiştir + gönderim: kilitlenme yok', async () => {
    const hatalar = await yaris(
      durumSifirla,
      () => toplu('changeUnit', ikinciBirimId),
      gonder,
    );
    expect(hatalar).toEqual([]);
    const tasinan = await pool.query(
      `SELECT count(*)::int AS n FROM people.persons WHERE tenant_id = $1 AND unit_id = $2`,
      [tenantId, ikinciBirimId],
    );
    expect(tasinan.rows[0].n).toBe(KISI);
  }, 120_000);

  it('aktifleştir + gönderim: kilitlenme yok', async () => {
    const hatalar = await yaris(
      async () => {
        await durumSifirla();
        await pool.query(
          `UPDATE people.persons SET status = 'passive', deactivated_at = now() WHERE tenant_id = $1`,
          [tenantId],
        );
      },
      () => toplu('reactivate'),
      gonder,
    );
    expect(hatalar).toEqual([]);
    const aktif = await pool.query(
      `SELECT count(*)::int AS n FROM people.persons WHERE tenant_id = $1 AND status = 'active'`,
      [tenantId],
    );
    expect(aktif.rows[0].n).toBe(KISI);
  }, 120_000);

  it('gruba ekle + Excel aktarımı: kilitlenme yok', async () => {
    const hatalar = await yaris(
      async (tur) => {
        await durumSifirla();
        return aktarimHazirla(tur);
      },
      () => toplu('addToGroup', grupId),
      async (onizlemeId) => {
        const res = await aktar(onizlemeId as string);
        return res.status === 200 ? null : `aktarım ${res.status}`;
      },
    );
    expect(hatalar).toEqual([]);
    const uye = await pool.query(
      'SELECT count(*)::int AS n FROM people.group_members WHERE group_id = $1',
      [grupId],
    );
    expect(uye.rows[0].n).toBe(KISI);
  }, 180_000);

  it('gruba ekle + gönderim: zaten çakışmaz (yabancı anahtar kilidi FOR SHARE ile uyumlu)', async () => {
    const hatalar = await yaris(
      durumSifirla,
      () => toplu('addToGroup', grupId),
      gonder,
    );
    expect(hatalar).toEqual([]);
  }, 120_000);

  it('iki yönetici aynı gruba aynı kişileri ters sırayla ekler: kilitlenme yok', async () => {
    // Aynı (grup, kişi) üyeliğini yazan ikinci işlem birincinin bitmesini bekler; ikisi
    // üyelikleri farklı sırayla yazarsa ortada birbirini bekleyebilir.
    const hatalar = await yaris(
      durumSifirla,
      () => toplu('addToGroup', grupId),
      async () => {
        const res = await toplu('addToGroup', grupId, {
          duz: true,
          kim: oturum2,
        });
        return res.status === 200 || res.status === 201
          ? null
          : `ikinci ${res.status}`;
      },
      // Gruba ekleme kısa sürer: ikinci istek 0–33 ms arasında başlasın
      { tur: 12, gecikme: (tur) => (tur - 1) * 3 },
    );
    expect(hatalar).toEqual([]);
    const uye = await pool.query(
      'SELECT count(*)::int AS n FROM people.group_members WHERE group_id = $1',
      [grupId],
    );
    expect(uye.rows[0].n).toBe(KISI);
  }, 120_000);
});
