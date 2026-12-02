// Sunucu tarafı doldurma doğrulaması birim testleri: zorunluluk, koşullu görünürlük, tip kuralları.
import { describe, expect, it } from 'vitest';
import { gonderimiDogrula } from './submit-validate.js';

describe('gonderimiDogrula', () => {
  it('zorunlu soruları eksik bırakınca REQUIRED döner', () => {
    const def = {
      sections: [
        {
          id: 's1',
          questions: [
            { id: 'q1', type: 'scale5', required: true },
            { id: 'q2', type: 'short_text', required: true },
            { id: 'q3', type: 'long_text', required: false },
          ],
        },
      ],
    };
    const r = gonderimiDogrula(def, { q2: '   ' }, {});
    expect(r.hatalar).toEqual({ q1: 'REQUIRED', q2: 'REQUIRED' });
  });

  it('koşullu mantıkta gizli kalan zorunlu soru istenmez ve gönderilen cevabı elenir', () => {
    const def = {
      sections: [
        {
          id: 's1',
          questions: [
            {
              id: 'q1',
              type: 'scale5',
              required: true,
            },
            {
              id: 'q2',
              type: 'long_text',
              required: true,
              logic: {
                match: 'all',
                rules: [{ questionId: 'q1', op: 'lt', values: [3] }],
              },
            },
            {
              id: 'q3',
              type: 'short_text',
              required: true,
              logic: {
                match: 'all',
                rules: [{ questionId: 'q2', op: 'answered' }],
              },
            },
          ],
        },
      ],
    };

    // q1=5 → q2 gizli (zorunlu değil), q2'ye sahte cevap yollansa bile elenir ve q3 de gizli kalır
    const gizli = gonderimiDogrula(
      def,
      { q1: 5, q2: 'gizli alana sızma', q3: 'zincir sızma' },
      {},
    );
    expect(gizli.hatalar).toEqual({});
    expect(gizli.gorunurCevaplar).toEqual({ q1: 5 });

    // q1=2 → q2 görünür ve zorunlu; q2 boşsa REQUIRED
    const acik = gonderimiDogrula(def, { q1: 2 }, {});
    expect(acik.hatalar).toEqual({ q2: 'REQUIRED' });

    // q1=2 ve q2 dolu → q3 görünür ve zorunlu
    const zincir = gonderimiDogrula(def, { q1: 2, q2: 'neden' }, {});
    expect(zincir.hatalar).toEqual({ q3: 'REQUIRED' });
  });

  it('Diğer seçeneği, çoklu seçim sınırları, sayı/tarih aralığı ve matris satırlarını denetler', () => {
    const def = {
      sections: [
        {
          id: 's1',
          questions: [
            {
              id: 'tek',
              type: 'single',
              required: true,
              allowOther: true,
              options: [{ id: 'a' }, { id: 'b' }],
            },
            {
              id: 'cok',
              type: 'multi',
              required: true,
              minSelect: 2,
              maxSelect: 2,
              options: [{ id: 'x' }, { id: 'y' }, { id: 'z' }],
            },
            {
              id: 'sayi',
              type: 'number',
              min: 1,
              max: 10,
              decimals: false,
            },
            {
              id: 'tarih',
              type: 'date',
              minDate: '2026-01-01',
              maxDate: '2026-12-31',
            },
            {
              id: 'mat',
              type: 'matrix',
              required: true,
              rows: [{ id: 'r1' }, { id: 'r2' }],
            },
          ],
        },
      ],
    };

    const bozuk = gonderimiDogrula(
      def,
      {
        tek: '__other',
        cok: ['x'],
        sayi: 3.5,
        tarih: '2025-12-31',
        mat: { r1: 4 },
      },
      { tek: '  ' },
    );
    expect(bozuk.hatalar).toEqual({
      tek: 'OTHER_REQUIRED',
      cok: 'INVALID',
      sayi: 'INVALID',
      tarih: 'INVALID',
      mat: 'REQUIRED',
    });

    const gecerli = gonderimiDogrula(
      def,
      {
        tek: '__other',
        cok: ['x', 'y'],
        sayi: 7,
        tarih: '2026-06-15',
        mat: { r1: 4, r2: 5 },
      },
      { tek: 'Kendi cevabım' },
    );
    expect(gecerli.hatalar).toEqual({});
  });

  it('geçersiz seçenek, tekrarlı liste ve çoklu metin zorunlu alanlarını yakalar', () => {
    const def = {
      sections: [
        {
          id: 's1',
          questions: [
            {
              id: 'acilir',
              type: 'dropdown',
              required: true,
              options: [{ id: 'o1' }],
            },
            {
              id: 'liste',
              type: 'repeat_list',
              minItems: 2,
              maxItems: 3,
            },
            {
              id: 'cokMetin',
              type: 'multi_text',
              required: true,
              fields: [
                { id: 'ad', required: true },
                { id: 'not', required: false },
              ],
            },
          ],
        },
      ],
    };

    expect(
      gonderimiDogrula(
        def,
        {
          acilir: 'sahte_secenek',
          liste: ['tek madde'],
          cokMetin: { not: 'var ama ad yok' },
        },
        {},
      ).hatalar,
    ).toEqual({
      acilir: 'INVALID',
      liste: 'INVALID',
      cokMetin: 'REQUIRED',
    });
  });

  it('belge boşsa veya belge dışı anahtar (__consent) varsa bozmadan geçirir', () => {
    expect(
      gonderimiDogrula(null, { k1: 4, __consent: 'yes' }, {}),
    ).toEqual({
      hatalar: {},
      gorunurCevaplar: { k1: 4, __consent: 'yes' },
    });
  });
});

