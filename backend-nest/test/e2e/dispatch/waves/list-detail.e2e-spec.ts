// Gönderim listesi ve detayı: kapsam, süzgeç, teslim sayıları, alıcılar.

import { describe, expect, it } from 'vitest';
import {
  ac,
  al,
  anketId,
  BASKASI,
  giris,
  kisiler,
  ortamiKur,
  pool,
  tenantId,
  yap,
  zaman,
} from './ortam.js';

ortamiKur('list-detail');

describe('gönderim listesi ve detayı', () => {
  it('detay: mod ve kanal başına davet mesajları', async () => {
    const id = await ac();
    const d = (await al(`/${id}`).expect(200)).body;
    expect(d.sendMode).toBe('sequential');
    expect(d.channelStats).toHaveLength(1);
    expect(d.channelStats[0]).toMatchObject({ channel: 'sms' });
    // Kanal başına mesaj sayısı teslim hunisiyle tutarlı (tek kanal, yedek yok)
    const c = d.channelStats[0];
    expect(c.queued + c.sent + c.failed).toBe(
      d.delivery.queued + d.delivery.sent + d.delivery.failed,
    );
  });

  it('liste: yalnız kendi gönderimleri, taslak üstte, süzgeç ve anket listesi', async () => {
    const dalga = await ac();
    const taslak = (
      await yap('/drafts', {
        state: { surveyId: anketId, name: 'Taslak' },
      }).expect(201)
    ).body.id as string;
    const r = (await al('').expect(200)).body;
    expect(r.items.map((x: { id: string }) => x.id)).toEqual([taslak, dalga]);
    expect(r.items[1]).toMatchObject({
      status: 'sending',
      recipients: 6,
      channels: ['sms'],
      locked: true,
      completed: null,
    });
    expect(r.items[0]).toMatchObject({ status: 'draft', startAt: null });
    expect(r.surveys).toEqual([{ id: anketId, title: 'Dalga Anketi' }]);
    expect((await al('?status=draft').expect(200)).body.items).toHaveLength(1);
    expect(
      (await al('', await giris(BASKASI)).expect(200)).body.items,
    ).toHaveLength(0);
  });

  it('detay: teslim sayıları SMS gidince değişir; başkası ve bozuk kimlik 404', async () => {
    const id = await ac();
    expect((await al(`/${id}`).expect(200)).body.delivery).toEqual({
      queued: 6,
      sent: 0,
      delivered: 0,
      read: 0,
      failed: 0,
    });
    await zaman.tick(new Date(), tenantId);
    const d = (await al(`/${id}`).expect(200)).body;
    expect(d).toMatchObject({
      threshold: 5,
      smsText: 'Merhaba {ad}: {link}',
      reminder: null,
      daily: null,
    });
    expect(d.delivery).toEqual({
      queued: 0,
      sent: 6,
      delivered: 0,
      read: 0,
      failed: 0,
    });
    expect(
      (await al(`/${id}`, await giris(BASKASI)).expect(404)).body.code,
    ).toBe('WAVE_NOT_FOUND');
    await al('/abc').expect(404);
  });

  it('isimli: hatırlatma kuralı ve planlı hatırlatmalar, günlük katılım', async () => {
    const id = await ac({
      privacy: 'named',
      reminder: { everyDays: 2, maxCount: 2, templateId: '' },
    });
    const d = (await al(`/${id}`).expect(200)).body;
    expect(d.reminder).toEqual({ everyDays: 2, maxCount: 2 });
    expect(d.reminders.map((r: { status: string }) => r.status)).toEqual([
      'planned',
      'planned',
    ]);
    expect(Array.isArray(d.daily)).toBe(true);
  });

  it('alıcılar anonimde 403, isimlide durumlarıyla; teslim listesi ikisinde de var', async () => {
    const anonim = await ac();
    expect((await al(`/${anonim}/recipients`).expect(403)).body.code).toBe(
      'FORBIDDEN',
    );
    const teslim = (await al(`/${anonim}/deliveries`).expect(200)).body;
    expect(teslim).toHaveLength(6);
    expect(Object.keys(teslim[0]).sort()).toEqual([
      'delivery',
      'name',
      'personId',
      'unit',
    ]);

    const isimli = await ac({ privacy: 'named' });
    await pool.query(
      `UPDATE dist.invitations SET progress_state='completed' WHERE wave_id=$1 AND person_id=$2`,
      [isimli, kisiler[0]],
    );
    const r = (await al(`/${isimli}/recipients`).expect(200)).body;
    expect(
      r.find((x: { personId: string }) => x.personId === kisiler[0]),
    ).toMatchObject({
      state: 'completed',
      unit: 'Dalga Kök',
    });
    expect(
      r.filter((x: { state: string }) => x.state === 'pending'),
    ).toHaveLength(5);
  });
});
