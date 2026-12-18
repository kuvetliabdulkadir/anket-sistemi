// Kuyrukta kanala göre mesaj şablonları.
// Gerçek veritabanı; SMS, WhatsApp ve e-posta sürücüleri yerine gelenleri kaydeden test sürücüleri.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  posta,
  wa,
  pool,
  worker,
  tenantId,
  q,
  sablon,
  kur,
  mesajOku,
} from './ortam.js';
ortamiKur('sablon');

describe('kanal şablonları', () => {
  it('kurumun varsayılan e-posta şablonu kullanılır: konu ve gövde doldurulur, düğme eklenir', async () => {
    await q(
      `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, subject, is_default)
       VALUES ($1,'email','invite','E2E posta',$2,'{anket_adi} için görüşünüz',true)`,
      [tenantId, 'Sayın {ad},\n\nLütfen katılın: {link}'],
    );
    try {
      await kur({
        politika: 'email',
        eposta: 'c@ornek.com',
        telefon: '+905551110005',
      });
      await worker.processBatch(50, tenantId);
      const g = posta.giden[0]!;
      expect(g.subject).toBe('E2E WA Anketi için görüşünüz');
      expect(g.text).toMatch(/^Sayın Ayşe,/);
      expect(g.html).toContain('Anketi aç');
    } finally {
      await pool.query(
        `DELETE FROM dist.message_templates WHERE tenant_id=$1 AND channel='email'`,
        [tenantId],
      );
    }
  });

  it('gönderimin seçtiği WhatsApp şablonu (wa_template_id) kullanılır', async () => {
    const id = await sablon({ ad: 'secilen_davet' });
    const { dalga } = await kur();
    await q(`UPDATE dist.waves SET wa_template_id=$2 WHERE id=$1`, [dalga, id]);
    await worker.processBatch(50, tenantId);
    expect(wa.giden[0]!.template.name).toBe('secilen_davet');
  });

  it('seçilen WhatsApp şablonu onaysızsa varsayılana düşülmez, sıradaki kanal', async () => {
    const id = await sablon({ ad: 'onaysiz_davet', onay: 'pending' });
    const { dalga, mesaj } = await kur();
    await q(`UPDATE dist.waves SET wa_template_id=$2 WHERE id=$1`, [dalga, id]);
    await worker.processBatch(50, tenantId);
    expect(wa.giden).toHaveLength(0);
    expect((await mesajOku(mesaj)).channel).toBe('sms');
  });
});
