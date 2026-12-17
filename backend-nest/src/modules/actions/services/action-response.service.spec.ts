// Tekil aksiyon cevap özeti birim testleri: ad her zaman görünür, telefon/e-posta yalnız iletişim='yes' ise çözülür.
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { encrypt, loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { ActionResponseService } from './action-response.service.js';

const ANAHTAR = randomBytes(32).toString('base64');
const yorumSifrele = (t: string) => encrypt(t, deriveKey(loadKey(ANAHTAR), 'comment-text'));

function kur(veri: unknown) {
  const repo = { tekilCevap: vi.fn().mockResolvedValue(veri) } as never;
  const crypto = {
    decryptPhone: vi.fn().mockReturnValue('+905551112233'),
    decryptEmail: vi.fn().mockReturnValue('ali@example.com'),
  } as never;
  const cfg = { get: () => ANAHTAR } as never;
  return { svc: new ActionResponseService(repo, crypto, cfg), crypto };
}

const bazVeri = {
  kisi: {
    response_id: 'r1',
    first_name: 'Ali',
    last_name: 'Yılmaz',
    phone_enc: Buffer.from('enc-phone'),
    email_enc: Buffer.from('enc-email'),
    submitted_at: '2026-12-11T09:00:00.000Z',
    has_follow_up: false,
  },
  satirlar: [
    { question_text: 'Ders', row_label: null, type: 'scale5', reverse: true, points: null, value_num: 5, comment_text: null },
    { question_text: 'Hoca', row_label: null, type: 'star', reverse: false, points: null, value_num: 5, comment_text: null },
    { question_text: 'Yorum', row_label: null, type: 'long_text', reverse: false, points: null, value_num: null, comment_text: 'Kargo geç geldi' },
    { question_text: 'Boş yorum', row_label: null, type: 'long_text', reverse: false, points: null, value_num: null, comment_text: '   ' },
  ],
};

describe('ActionResponseService', () => {
  it('iletişim=hayır ise ad görünür ama telefon/e-posta çözülmez; ters puan çevrilir; boş yorum atlanır', async () => {
    const { svc, crypto } = kur(bazVeri);
    const r = await svc.ozet('10', 'no');
    expect(r?.respondentName).toBe('Ali Yılmaz');
    expect(r?.contactConsent).toBe('no');
    expect(r?.phone).toBeNull();
    expect(r?.email).toBeNull();
    expect((crypto as { decryptPhone: ReturnType<typeof vi.fn> }).decryptPhone).not.toHaveBeenCalled();
    expect(r?.scores).toEqual([
      { question: 'Ders', type: 'scale5', raw: 5, max: 5, reverse: true, score10: 2 },
      { question: 'Hoca', type: 'star', raw: 5, max: 5, reverse: false, score10: 10 },
    ]);
    expect(r?.comments).toEqual([{ question: 'Yorum', text: 'Kargo geç geldi' }]);
  });

  it('iletişim=evet ise telefon ve e-posta çözülür', async () => {
    const { svc } = kur(bazVeri);
    const r = await svc.ozet('10', 'yes');
    expect(r?.contactConsent).toBe('yes');
    expect(r?.phone).toBe('+905551112233');
    expect(r?.email).toBe('ali@example.com');
  });

  it('K9: yorumdaki ad yalnız iletişim=evet iken açık gösterilir, aksi hâlde maskeli kalır', async () => {
    const veri = {
      ...bazVeri,
      satirlar: [
        {
          question_text: 'Yorum', row_label: null, type: 'long_text', reverse: false, points: null, value_num: null,
          comment_text: '[isim gizlendi] – kasada bekledim', comment_ct: yorumSifrele('Ali – kasada bekledim'),
        },
      ],
    };
    const evet = await kur(veri).svc.ozet('10', 'yes');
    expect(evet?.comments).toEqual([{ question: 'Yorum', text: 'Ali – kasada bekledim' }]);
    const hayir = await kur(veri).svc.ozet('10', 'no');
    expect(hayir?.comments).toEqual([{ question: 'Yorum', text: '[isim gizlendi] – kasada bekledim' }]);
  });

  it('K9: şifreli metin çözülemezse maskeli metin kalır', async () => {
    const veri = {
      ...bazVeri,
      satirlar: [
        {
          question_text: 'Yorum', row_label: null, type: 'long_text', reverse: false, points: null, value_num: null,
          comment_text: '[isim gizlendi] geldi', comment_ct: Buffer.from('bozuk'),
        },
      ],
    };
    const r = await kur(veri).svc.ozet('10', 'yes');
    expect(r?.comments).toEqual([{ question: 'Yorum', text: '[isim gizlendi] geldi' }]);
  });

  it('davet kimliği yoksa null döner', async () => {
    const { svc } = kur(bazVeri);
    expect(await svc.ozet(null, null)).toBeNull();
  });
});
