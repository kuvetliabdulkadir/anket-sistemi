import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { durIstegi, imzaGecerli, parcalar } from './meta-webhook.js';

describe('Meta webhook yardımcıları', () => {
  it('imza ham gövdeden: doğru anahtar geçer; başka anahtar, bozuk başlık, değişmiş gövde geçmez', () => {
    const ham = Buffer.from('{"a":1}');
    const imza =
      'sha256=' + createHmac('sha256', 'k1').update(ham).digest('hex');
    expect(imzaGecerli(ham, imza, 'k1')).toBe(true);
    expect(imzaGecerli(ham, imza, 'k2')).toBe(false);
    expect(imzaGecerli(Buffer.from('{"a": 1}'), imza, 'k1')).toBe(false);
    expect(imzaGecerli(ham, undefined, 'k1')).toBe(false);
    expect(imzaGecerli(ham, 'sha1=abc', 'k1')).toBe(false);
    expect(imzaGecerli(ham, 'sha256=zz', 'k1')).toBe(false);
  });

  it('yalnız messages alanı: durumlar ve gelen metin; tanınmayan parça atlanır', () => {
    const p = parcalar({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            { field: 'account_update', value: {} },
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '123' },
                statuses: [
                  { id: 'w1', status: 'read', timestamp: '1700000000' },
                  {
                    id: 'w2',
                    status: 'failed',
                    timestamp: '1700000001',
                    errors: [{ code: 131026 }],
                  },
                  { id: 'w3', status: 'deleted', timestamp: '1' },
                  { status: 'read', timestamp: '1' },
                ],
                messages: [
                  { from: '905551112233', type: 'text', text: { body: 'DUR' } },
                  {
                    from: '905551112233',
                    type: 'button',
                    button: { text: 'Durdur' },
                  },
                  { from: '905551112233', type: 'image' },
                ],
              },
            },
            {
              field: 'messages',
              value: {
                statuses: [{ id: 'x', status: 'read', timestamp: '1' }],
              },
            },
          ],
        },
      ],
    });
    expect(p).toEqual([
      {
        phoneNumberId: '123',
        durumlar: [
          {
            wamid: 'w1',
            durum: 'read',
            zaman: new Date(1700000000000),
            hataKodu: null,
          },
          {
            wamid: 'w2',
            durum: 'failed',
            zaman: new Date(1700000001000),
            hataKodu: 131026,
          },
        ],
        gelenler: [
          { from: '905551112233', metin: 'DUR' },
          { from: '905551112233', metin: 'Durdur' },
          { from: '905551112233', metin: '' },
        ],
      },
    ]);
    expect(parcalar({ object: 'page' })).toEqual([]);
    expect(parcalar(null)).toEqual([]);
  });

  it('durdurma isteği: DUR / İPTAL / STOP (harf, boşluk, nokta fark etmez); başka metin değil', () => {
    for (const m of [
      'DUR',
      'dur',
      ' Dur. ',
      'iptal',
      'İptal!',
      'IPTAL',
      'stop',
      'Stop',
    ])
      expect(durIstegi(m), m).toBe(true);
    for (const m of ['', 'durdur', 'dur lütfen', 'merhaba', 'STOPP', 'd u r'])
      expect(durIstegi(m), m).toBe(false);
  });
});
