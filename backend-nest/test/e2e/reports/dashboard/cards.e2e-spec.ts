// Genel Bakış: otomatik gönderim ve sistem kartları
import { describe, expect, it } from 'vitest';
import {
  SAHIP,
  YONETICI,
  al,
  anket,
  govde,
  pool,
  sahipId,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('kartlar');

describe('Genel Bakış: otomatik gönderim ve sistem kartları', () => {
  it('otomatik gönderim: kural yoksa boş; etkin kural varsa sayılar', async () => {
    expect((await al(SAHIP, 'automations')).text).toMatch(/^(null)?$/);
    await pool.query(
      `INSERT INTO dist.automation_rules (tenant_id, owner_id, survey_id, name, status, event_type, config)
       VALUES ($1,$2,$3,'Satış sonrası','active','sale','{}')`,
      [tenantId, sahipId, anket.S2],
    );
    expect(await govde(SAHIP, 'automations')).toEqual({
      ruleCount: 1,
      sentLast7: 0,
      rateLast7: 0,
      followUps: 0,
    });
  });

  it('sistem kartı yalnız süper yönetici; SMS bakiyesi bilinmiyor', async () => {
    await govde(SAHIP, 'system', 403);
    const s = await govde(YONETICI, 'system');
    expect(s).toMatchObject({ smsBalance: null, smsLow: false });
    expect(s.pendingUsers).toBeGreaterThanOrEqual(1);
    // Kanal durumu: üç kanal sırayla; gizli değer yok
    expect(s.channels.map((c: { channel: string }) => c.channel)).toEqual([
      'sms',
      'whatsapp',
      'email',
    ]);
    for (const c of s.channels)
      expect(Object.keys(c).sort()).toEqual([
        'channel',
        'lastErrorCode',
        'lastSuccessAt',
        'state',
        'webhook',
      ]);
    // Testte zamanlayıcı kendiliğinden başlamaz
    expect(s.scheduler).toMatchObject({ state: 'off', lastRunAt: null });
    // Parolası olan, 2FA kurmamış yönetici (bu testin yöneticisi) sayılır
    expect(s.no2fa).toBeGreaterThanOrEqual(1);
  });
});
