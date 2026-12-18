// Yerleşik davet / hatırlatma metinleri: kuyruktaki SMS'in seçim sırası ve denetim kaydı.
// Sözleşme: frontend/packages/api/src/settings.ts (builtinMessagesApi)
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  surucu,
  pool,
  sunucu,
  tenantId,
  giris,
  gonder,
  ortamiKur,
} from './ortam.js';
ortamiKur('kuyruk');

describe('yerleşik metinler — kuyruktaki SMS', () => {
  it('seçim sırası: kod metni → düzenlenmiş metin → varsayılan şablon; DELETE kod metnini geri getirir', async () => {
    const o = await giris(ADMIN);
    expect(await gonder()).toMatch(
      /^Merhaba Ayşe, "E2E Yerleşik Anket" anketine katılımınızı bekliyoruz\. Son gün 01\.12\.2099: http/,
    );

    await sunucu
      .put('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', o)
      .send({ body: 'KURUMUN METNİ {ad} {link}' })
      .expect(200);
    const l = await sunucu
      .get('/api/settings/builtin-messages')
      .set('Cookie', o)
      .expect(200);
    expect(
      l.body.find(
        (x: { channel: string; kind: string }) =>
          x.channel === 'sms' && x.kind === 'invite',
      ).custom,
    ).toEqual({
      body: 'KURUMUN METNİ {ad} {link}',
    });
    surucu.giden = [];
    expect(await gonder()).toMatch(/^KURUMUN METNİ Ayşe http/);

    // kurumun varsayılan şablonu (is_default) yerleşik metne baskındır
    await pool.query(
      `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, is_default)
       VALUES ($1,'sms','invite','Varsayılan','ŞABLON {ad} {link}',true)`,
      [tenantId],
    );
    surucu.giden = [];
    expect(await gonder()).toMatch(/^ŞABLON Ayşe http/);

    // şablon kalkınca yine düzenlenmiş metin; sıfırlayınca kod metni
    await pool.query(
      `DELETE FROM dist.message_templates WHERE tenant_id = $1`,
      [tenantId],
    );
    await sunucu
      .delete('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', o)
      .expect(204);
    const l2 = await sunucu
      .get('/api/settings/builtin-messages')
      .set('Cookie', o)
      .expect(200);
    expect(l2.body.every((x: { custom: unknown }) => x.custom === null)).toBe(
      true,
    );
    surucu.giden = [];
    expect(await gonder()).toMatch(
      /^Merhaba Ayşe, "E2E Yerleşik Anket" anketine katılımınızı/,
    );
  });

  it('denetim kaydı yazılır (metin yazılmaz)', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', o)
      .send({ body: 'GİZLİ-DEĞİL {link}' })
      .expect(200);
    await sunucu
      .delete('/api/settings/builtin-messages/sms/invite')
      .set('Cookie', o)
      .expect(204);
    const r = await pool.query(
      `SELECT action, meta::text AS meta FROM audit.log WHERE tenant_id=$1 AND action LIKE 'setting.builtinMessage%' ORDER BY id DESC LIMIT 2`,
      [tenantId],
    );
    expect(r.rows.map((x) => x.action)).toEqual([
      'setting.builtinMessageReset',
      'setting.builtinMessage',
    ]);
    expect(r.rows[1].meta).not.toContain('GİZLİ');
  });
});
