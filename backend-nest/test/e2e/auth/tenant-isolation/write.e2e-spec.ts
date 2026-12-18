// Kurumlar arası izolasyon, yazma: B kurumunun süper yöneticisi A kurumunun nesnelerini değiştiremez.
// Her yazma denemesinden sonra A'nın satırı veritabanından karşılaştırılır (kısmi yazma da yakalanır).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { REDDEDILEN, a, aDurumu, ortamiKur, oturumB, sunucu } from './ortam.js';

ortamiKur('write');

describe('B kurumunun süper yöneticisi A kurumunun nesnelerini DEĞİŞTİREMEZ', () => {
  const yazmalar = (): [
    string,
    'post' | 'put' | 'delete',
    string,
    object,
  ][] => [
    [
      'birim güncelle',
      'put',
      `/api/units/${a.birim}`,
      {
        name: 'B yazdı',
        typeId: '1',
        parentId: '',
        code: 'x',
        address: '',
        city: '',
        contact: '',
      },
    ],
    ['birim pasife al', 'post', `/api/units/${a.birim}/deactivate`, {}],
    ['kişi pasife al', 'post', `/api/people/${a.kisi}/deactivate`, {}],
    [
      'kişi telefonu aç',
      'post',
      `/api/people/${a.kisi}/reveal-phone`,
      { reason: 'izolasyon testi' },
    ],
    [
      'grup güncelle',
      'put',
      `/api/groups/${a.grup}`,
      { name: 'B yazdı', kind: 'static', rules: [], memberIds: [] },
    ],
    [
      'gruba üye ekle',
      'post',
      `/api/groups/${a.grup}/members`,
      { personIds: [a.kisi] },
    ],
    ['grup pasife al', 'post', `/api/groups/${a.grup}/deactivate`, {}],
    ['anket sil', 'delete', `/api/surveys/${a.anket}`, {}],
    ['anket kopyala', 'post', `/api/surveys/${a.anket}/duplicate`, {}],
    ['anket kapat', 'post', `/api/surveys/${a.anket}/close`, {}],
    ['dalga durdur', 'post', `/api/waves/${a.dalga}/stop`, {}],
    ['dalga sil', 'delete', `/api/waves/${a.dalga}`, {}],
    [
      'aksiyon durumu',
      'post',
      `/api/actions/${a.aksiyon}/state`,
      { state: 'done' },
    ],
    [
      'aksiyon notu',
      'post',
      `/api/actions/${a.aksiyon}/notes`,
      { text: 'B yazdı' },
    ],
    [
      'şablon güncelle',
      'put',
      `/api/message-templates/${a.sablon}`,
      { name: 'B yazdı', body: 'B {link}' },
    ],
    [
      'şablon varsayılan',
      'post',
      `/api/message-templates/${a.sablon}/default`,
      {},
    ],
    ['şablon sil', 'delete', `/api/message-templates/${a.sablon}`, {}],
    [
      'API anahtarını iptal et',
      'delete',
      `/api/settings/api-keys/${a.anahtar}`,
      {},
    ],
    [
      'içe aktarmayı uygula',
      'post',
      `/api/imports/${a.parti}/commit`,
      { mode: 'upsert', decisions: {}, deactivateMissing: null },
    ],
    ['yöneticiyi pasife al', 'post', `/api/managers/${a.admin}/deactivate`, {}],
    ['2FA sıfırla', 'post', `/api/users/${a.admin}/totp/reset`, {}],
  ];

  it('her yazma ucu reddeder, A verisi değişmez', async () => {
    const once = await aDurumu();
    const gecen: string[] = [];
    for (const [ad, yontem, yol, govde] of yazmalar()) {
      const res = await sunucu[yontem](yol)
        .set('Cookie', oturumB)
        .set('Idempotency-Key', `iso-${randomBytes(6).toString('hex')}`)
        .send(govde);
      if (!REDDEDILEN.includes(res.status))
        gecen.push(`${ad} ${yontem.toUpperCase()} ${yol} → ${res.status}`);
    }
    expect(gecen).toEqual([]);
    expect(await aDurumu()).toEqual(once);
  });
});
