// Kural test SMS ucu (POST /api/automations/:id/test-event).
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  ADMIN,
  surucu,
  pool,
  sunucu,
  crypto,
  tenantId,
  oturum,
  q,
  olustur,
} from './ortam.js';

ortamiKur('test-sms');

describe('kural test SMS ucu', () => {
  it('telefon yoksa 422; varsa 204 + SMS gider; saatte 5 sınırında 429', async () => {
    const adminRow = await q(
      `SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)`,
      [tenantId, ADMIN],
    );
    const adminId = adminRow.id as string;
    const kuralId = await olustur({
      smsText: 'Merhaba {ad}, {anket_adi} {link}',
    });

    // Önce telefon yok → 422 { phone: 'missing' }
    await pool.query(
      `UPDATE iam.users SET phone_enc=NULL, phone_last4=NULL WHERE id=$1`,
      [adminId],
    );
    await pool.query(
      `DELETE FROM dist.messages WHERE user_id=$1 AND kind='test'`,
      [adminId],
    );
    const eksik = await sunucu
      .post(`/api/automations/${kuralId}/test-event`)
      .set('Cookie', oturum)
      .expect(422);
    expect(eksik.body.fields).toEqual({ phone: 'missing' });

    // Telefon tanımlanır → 204 ve sahte sürücüye örnek linkli SMS düşer
    await pool.query(
      `UPDATE iam.users SET phone_enc=$2, phone_last4='4455' WHERE id=$1`,
      [adminId, crypto.encryptPhone('+905551114455')],
    );
    surucu.giden.length = 0;
    await sunucu
      .post(`/api/automations/${kuralId}/test-event`)
      .set('Cookie', oturum)
      .expect(204);
    expect(surucu.giden).toHaveLength(1);
    expect(surucu.giden[0]!.to).toBe('+905551114455');
    expect(surucu.giden[0]!.text).toContain('ornek-test-linki');

    const log = await q(
      `SELECT action FROM audit.log WHERE tenant_id=$1 AND action='automation.test' AND subject_id=$2 ORDER BY id DESC LIMIT 1`,
      [tenantId, kuralId],
    );
    expect(log?.action).toBe('automation.test');

    // Toplam 5 test sonrası 6. istek 429 RATE_LIMITED
    for (let i = 0; i < 4; i++) {
      await sunucu
        .post(`/api/automations/${kuralId}/test-event`)
        .set('Cookie', oturum)
        .expect(204);
    }
    const sinir = await sunucu
      .post(`/api/automations/${kuralId}/test-event`)
      .set('Cookie', oturum)
      .expect(429);
    expect(sinir.body.code).toBe('RATE_LIMITED');

    await pool.query(
      `DELETE FROM dist.messages WHERE user_id=$1 AND kind='test'`,
      [adminId],
    );
    await pool.query(
      `UPDATE iam.users SET phone_enc=NULL, phone_last4=NULL WHERE id=$1`,
      [adminId],
    );
  });
});
