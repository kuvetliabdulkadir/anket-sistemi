// Tekil aksiyon cevap özeti birim testleri: ad her zaman görünür, telefon/e-posta yalnız iletişim='yes' ise çözülür.
import { describe, expect, it, vi } from 'vitest';
import { ActionResponseService } from './action-response.service.js';

function kur(veri: unknown) {
  const repo = { tekilCevap: vi.fn().mockResolvedValue(veri) } as never;
  const crypto = {
    decryptPhone: vi.fn().mockReturnValue('+905551112233'),
    decryptEmail: vi.fn().mockReturnValue('ali@example.com'),
  } as never;
  return { svc: new ActionResponseService(repo, crypto), crypto };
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

  it('davet kimliği yoksa null döner', async () => {
    const { svc } = kur(bazVeri);
    expect(await svc.ozet(null, null)).toBeNull();
  });
});
