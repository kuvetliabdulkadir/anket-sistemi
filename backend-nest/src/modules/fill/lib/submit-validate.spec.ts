import { cevapSatirlari } from './answer-rows.js';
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

  it('tarih sınırı: past gelecek tarihi, future geçmiş tarihi reddeder (1 gün pay)', () => {
    const def = {
      sections: [{ id: 's', questions: [
        { id: 'dogum', type: 'date', dateLimit: 'past' },
        { id: 'randevu', type: 'date', dateLimit: 'future' },
      ] }],
    };
    const gun = (fark: number) => new Date(Date.now() + fark * 86_400_000).toISOString().slice(0, 10);
    expect(gonderimiDogrula(def, { dogum: gun(5), randevu: gun(-5) }, {}).hatalar).toEqual({
      dogum: 'INVALID',
      randevu: 'INVALID',
    });
    expect(gonderimiDogrula(def, { dogum: '1990-05-01', randevu: gun(3) }, {}).hatalar).toEqual({});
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


describe('Formdan yazılacak satıra', () => {
  const check = (type: string, value: unknown, extra = {}) =>
    gonderimiDogrula({ sections: [{ questions: [{ id: 'q', type, ...extra }] }] }, { q: value }, {});
  it.each([['42',42], ['3,5',3.5], ['-0.05',-0.05], ['0',0], ['9999,99',9999.99]] as const)('sayı %s kaybolmaz', (raw, expected) => {
    const result = check('number', raw, {decimals:true});
    expect(result.hatalar).toEqual({});
    const map = new Map([['q', {id:'1',type:'number',options:new Map(),rows:new Map()}]]);
    expect(cevapSatirlari(result.gorunurCevaplar, {}, map)).toEqual([{questionId:'1', valueNum:expected}]);
  });
  it('saklanamayan değerleri ve sınır dışı puanları reddeder', () => {
    for (const value of [10000, '-10000', '1,234', true, ['5'], ' ']) {
      expect(check('number',value,{decimals:true}).hatalar.q).toBe('INVALID');
    }
    for (const type of ['star','scale5','semantic_diff']) {
      for (const value of [0, 2.5, 6]) expect(check(type,value).hatalar.q).toBe('INVALID');
    }
    expect(check('semantic_diff',7,{points:7}).hatalar).toEqual({});
    expect(check('nps',0).hatalar).toEqual({});
    expect(check('nps',11).hatalar.q).toBe('INVALID');
    for (const value of [{bad:1},{a:6},{a:2.5}]) expect(check('matrix',value,{rows:[{id:'a'}]}).hatalar.q).toBe('INVALID');
    expect(check('ranking',['a','a']).hatalar.q).toBe('INVALID');
  });
  it('isteğe bağlı çoklu metinde kısmi yanıtı kontrol eder', () => {
    const fields = [{id:'a',required:true},{id:'b'}];
    expect(check('multi_text',{b:'x'},{fields}).hatalar.q).toBe('REQUIRED');
    expect(check('multi_text',{b:' '},{fields}).hatalar).toEqual({});
    expect(check('multi_text',{c:'x'},{fields}).hatalar.q).toBe('INVALID');
  });
});
