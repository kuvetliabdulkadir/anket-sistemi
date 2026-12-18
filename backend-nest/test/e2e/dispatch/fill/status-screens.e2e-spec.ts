// Geçersiz, tamamlanmış, durdurulmuş, başlamamış ve süresi dolmuş link ekranları.

import { describe, expect, it } from 'vitest';
import { ac, cihazCerezi, davet, ortamiKur, pool, q } from './ortam.js';

ortamiKur('status');

describe('durum ekranları', () => {
  it('tanınmayan ve bozuk biçimli token geçersiz', async () => {
    expect((await ac('A'.repeat(43)).expect(200)).body).toEqual({
      status: 'invalid',
    });
    expect((await ac('kısa').expect(200)).body).toEqual({ status: 'invalid' });
  });

  it('doldurulmuş, durdurulmuş, başlamamış, süresi dolmuş', async () => {
    const tamam = await davet();
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE id=$1`,
      [tamam.id],
    );
    expect((await ac(tamam.token).expect(200)).body).toEqual({
      status: 'completed',
      logoPosition: 'left',
    });

    const durmus = await davet();
    await pool.query(
      `UPDATE dist.waves SET state='stopped', stopped_at=now() WHERE id=$1`,
      [durmus.dalga],
    );
    expect((await ac(durmus.token).expect(200)).body).toEqual({
      status: 'closed',
      logoPosition: 'left',
    });

    const planli = await davet({
      durum: 'scheduled',
      acilis: "now() + interval '2 days'",
      kapanis: "now() + interval '9 days'",
    });
    const p = (await ac(planli.token).expect(200)).body;
    expect(p.status).toBe('not_started');
    expect(p.opensAt).toBeTruthy();

    const dolmus = await davet({
      acilis: "now() - interval '9 days'",
      kapanis: "now() - interval '1 day'",
    });
    const e = (await ac(dolmus.token).expect(200)).body;
    expect(e.status).toBe('expired');
    expect(e.closedAt).toBeTruthy();
  });

  it('durum "ok" değilse cihaz bağlanmaz, link harcanmaz', async () => {
    const d = await davet({
      durum: 'scheduled',
      acilis: "now() + interval '2 days'",
      kapanis: "now() + interval '9 days'",
    });
    const res = await ac(d.token).expect(200);
    expect(cihazCerezi(res)).toBeNull();
    expect(
      (await q(`SELECT token_ver FROM dist.invitations WHERE id=$1`, [d.id]))
        .token_ver,
    ).toBe(1);
  });
});
