// Tek cihaz kilidi: alma, yenileme, devir ve süre dolumu.

import { describe, expect, it } from 'vitest';
import {
  ac,
  cihazCerezi,
  davet,
  dosyaAnahtari,
  ortamiKur,
  pool,
  sunucu,
} from './ortam.js';

ortamiKur('lock');
let sayac = 0;

describe('tek cihaz kilidi', () => {
  /** Linki açar, cihaz çerezini döner. */
  const acVeCerez = async (token: string) =>
    cihazCerezi(await ac(token).expect(200))!;
  const kilit = (token: string, cerez?: string) => {
    const r = sunucu.post(`/api/f/${token}/lease`);
    return cerez ? r.set('Cookie', cerez) : r;
  };
  const kalp = (token: string, cerez: string, leaseId: string) =>
    sunucu
      .post(`/api/f/${token}/lease/heartbeat`)
      .set('Cookie', cerez)
      .send({ leaseId });

  /** İkinci cihazı (devralma 3.10'da) doğrudan ekler: kendi linki ve çerezi olan etkin oturum. */
  async function ikinciCihaz(davetId: string) {
    const token = `ikinci-cihaz-${dosyaAnahtari()}-` + 'b'.repeat(30) + sayac++;
    const gizli = 'c'.repeat(42) + (sayac % 10);
    const { createHash } = await import('node:crypto');
    const h = (x: string) => createHash('sha256').update(x).digest();
    await pool.query(
      `INSERT INTO dist.fill_sessions (invitation_id, token_hash, secret_hash, via) VALUES ($1,$2,$3,'takeover')`,
      [davetId, h(token), h(gizli)],
    );
    return { token, cerez: `anket_fill=${gizli}` };
  }

  it('açılmadan kilit alınamaz; açılınca alınır, yenilenir, sayfa yenilenince yine aynı cihazda', async () => {
    const d = await davet();
    expect((await kilit(d.token).expect(409)).body.code).toBe(
      'LOCKED_ELSEWHERE',
    );
    const cerez = await acVeCerez(d.token);
    const { leaseId } = (await kilit(d.token, cerez).expect(200)).body;
    expect(leaseId).toMatch(/^[0-9a-f-]{36}$/);
    await kalp(d.token, cerez, leaseId).expect(204);
    expect((await kilit(d.token, cerez).expect(200)).body.leaseId).toBe(
      leaseId,
    ); // yenileme / ikinci sekme
  });

  it('kilit başka cihazdayken alınamaz; süresi dolunca geçer, eski cihaz "taşındı" (LEASE_LOST)', async () => {
    const d = await davet();
    const a = await acVeCerez(d.token);
    const { leaseId } = (await kilit(d.token, a).expect(200)).body;
    const b = await ikinciCihaz(d.id);
    expect((await kilit(b.token, b.cerez).expect(409)).body.code).toBe(
      'LEASE_HELD',
    );
    await pool.query(
      `UPDATE dist.invitations SET lease_until = now() - interval '1 second' WHERE id=$1`,
      [d.id],
    );
    await kilit(b.token, b.cerez).expect(200);
    expect((await kalp(d.token, a, leaseId).expect(409)).body.code).toBe(
      'LEASE_LOST',
    );
  });

  it('gönderimde "tek cihaz" kapalıysa kilit hep verilir', async () => {
    const d = await davet();
    await pool.query(
      `UPDATE dist.waves SET single_device = false WHERE id=$1`,
      [d.dalga],
    );
    const a = await acVeCerez(d.token);
    await kilit(d.token, a).expect(200);
    const b = await ikinciCihaz(d.id);
    await kilit(b.token, b.cerez).expect(200);
  });

  it('anket açıkken süresi dolarsa ya da doldurulursa 410', async () => {
    const d = await davet();
    const cerez = await acVeCerez(d.token);
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE id=$1`,
      [d.id],
    );
    expect((await kilit(d.token, cerez).expect(410)).body.code).toBe(
      'INVITATION_COMPLETED',
    );
    await pool.query(
      `UPDATE dist.invitations SET progress_state='opened' WHERE id=$1`,
      [d.id],
    );
    await pool.query(
      `UPDATE dist.waves SET closes_at = now() - interval '1 minute' WHERE id=$1`,
      [d.dalga],
    );
    expect((await kilit(d.token, cerez).expect(410)).body.code).toBe(
      'INVITATION_EXPIRED',
    );
  });
});
