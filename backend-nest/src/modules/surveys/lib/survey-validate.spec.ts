// survey-validate.ts testleri. Kurallar panelin editor/validate.ts dosyasıyla aynı olmalı;
// buradaki örnekler o dosyadaki her kuralı tek tek dener.
import { describe, expect, it } from 'vitest';
import { sorunlar, SINIR, TIP_ISLEMLERI, yapiHatasi } from './survey-validate.js';

const SINIRLAR = { thresholdFloor: 5, thresholdMax: 10 };
const AYAR = { privacy: 'anonymous', threshold: 5, refreshEvery: 5 };

/** Tek bölümlük belge. */
const belge = (questions: unknown[], settings: Record<string, unknown> = AYAR) => ({
  sections: [{ id: 's1', title: 'Genel', questions }],
  settings,
});
const tek = (q: Record<string, unknown>) => ({ id: 'q1', type: 'short_text', text: 'Soru', required: true, ...q });
const secenek = (...etiketler: string[]) => etiketler.map((label, i) => ({ id: `o${i + 1}`, label }));
const kodlar = (doc: ReturnType<typeof belge>) => sorunlar(doc, SINIRLAR).map((s) => s.code);

describe('yapiHatasi', () => {
  it('düzgün belge geçer; boş belge de geçer (taslak eksik olabilir)', () => {
    expect(yapiHatasi(belge([tek({})]).sections)).toBeNull();
    expect(yapiHatasi([])).toBeNull();
    expect(yapiHatasi([{ id: 's1', title: '', questions: [] }])).toBeNull();
  });

  it('17 tipin hepsi tanınır', () => {
    expect(Object.keys(TIP_ISLEMLERI)).toHaveLength(17);
    for (const type of Object.keys(TIP_ISLEMLERI)) expect(yapiHatasi(belge([tek({ type })]).sections)).toBeNull();
  });

  it('bozuk yerin yolunu verir', () => {
    expect(yapiHatasi(['x'])).toBe('sections[0]');
    expect(yapiHatasi([{ id: 's1', title: 'G' }])).toBe('sections[0].questions');
    expect(yapiHatasi(belge([tek({ type: 'video' })]).sections)).toBe('sections[0].questions[0].type');
    expect(yapiHatasi(belge([tek({ text: 5 })]).sections)).toBe('sections[0].questions[0].text');
    expect(yapiHatasi(belge([tek({ required: 'evet' })]).sections)).toBe('sections[0].questions[0].required');
    expect(yapiHatasi(belge([tek({ options: [{ id: 'o1' }] })]).sections)).toBe('sections[0].questions[0].options');
    expect(yapiHatasi(belge([tek({ logic: { match: 'xor', rules: [] } })]).sections)).toBe(
      'sections[0].questions[0].logic',
    );
    expect(
      yapiHatasi(belge([tek({ logic: { match: 'all', rules: [{ questionId: 'q0', op: 'drop' }] } })]).sections),
    ).toBe('sections[0].questions[0].logic');
  });

  it('tekrarlanan bölüm ya da soru kimliği reddedilir', () => {
    expect(yapiHatasi([{ id: 's1', title: '', questions: [] }, { id: 's1', title: '', questions: [] }])).toBe('sections[1].id');
    expect(yapiHatasi(belge([tek({}), tek({})]).sections)).toBe('sections[0].questions[1].id');
  });

  it('soru ve seçenek sayısı sınırı', () => {
    const cok = Array.from({ length: SINIR.soru + 1 }, (_, i) => tek({ id: `q${i}` }));
    expect(yapiHatasi(belge(cok).sections)).toBe(`sections[0].questions[${SINIR.soru}]`);
    const secenekler = Array.from({ length: SINIR.secenek + 1 }, (_, i) => ({ id: `o${i}`, label: 'x' }));
    expect(yapiHatasi(belge([tek({ type: 'single', options: secenekler })]).sections)).toBe(
      'sections[0].questions[0].options',
    );
  });
});

describe('sorunlar (panel validate.ts ile aynı)', () => {
  it('soru yoksa NO_QUESTIONS', () => {
    expect(kodlar(belge([]))).toEqual(['NO_QUESTIONS']);
  });

  it('eksiksiz anket sorunsuz', () => {
    expect(sorunlar(belge([tek({ type: 'single', options: secenek('Evet', 'Hayır') })]), SINIRLAR)).toEqual([]);
  });

  it('eşik aralığı ve güncelleme aralığı yalnız anonimde', () => {
    expect(kodlar(belge([tek({})], { ...AYAR, threshold: 4, refreshEvery: 5 }))).toEqual(['THRESHOLD_RANGE']);
    expect(kodlar(belge([tek({})], { ...AYAR, threshold: 11, refreshEvery: 20 }))).toEqual(['THRESHOLD_RANGE']);
    expect(kodlar(belge([tek({})], { ...AYAR, threshold: 7, refreshEvery: 6 }))).toEqual(['REFRESH_LOW']);
    expect(kodlar(belge([tek({})], { privacy: 'named', threshold: 99, refreshEvery: 1 }))).toEqual([]);
  });

  it('boş bölüm başlığı hata; birden çok bölümde boş bölüm uyarı', () => {
    const doc = {
      sections: [
        { id: 's1', title: ' ', questions: [tek({})] },
        { id: 's2', title: 'İki', questions: [] },
      ],
      settings: AYAR,
    };
    expect(sorunlar(doc, SINIRLAR)).toEqual([
      { level: 'error', code: 'SECTION_TITLE_EMPTY', sectionId: 's1' },
      { level: 'warning', code: 'SECTION_EMPTY', sectionId: 's2' },
    ]);
  });

  it('seçimli sorular: boş metin, az/boş/tekrarlı seçenek', () => {
    expect(kodlar(belge([tek({ text: ' ', type: 'single', options: secenek('A') })]))).toEqual(['TEXT_EMPTY', 'OPTIONS_FEW']);
    expect(kodlar(belge([tek({ type: 'multi', options: secenek('A', ' ') })]))).toEqual(['OPTION_EMPTY']);
    expect(kodlar(belge([tek({ type: 'ranking', options: secenek('Evet', 'EVET') })]))).toEqual(['OPTION_DUPLICATE']);
    expect(kodlar(belge([tek({ type: 'yes_no', options: secenek('Evet', '') })]))).toEqual(['OPTION_EMPTY']);
  });

  it('Evet/Hayır: alan yok/boş liste geçer (varsayılan yes/no), dolu listede tam iki seçenek', () => {
    expect(kodlar(belge([tek({ type: 'yes_no' })]))).toEqual([]);
    expect(kodlar(belge([tek({ type: 'yes_no', options: [] })]))).toEqual([]);
    expect(kodlar(belge([tek({ type: 'yes_no', options: secenek('Evet') })]))).toEqual(['YES_NO_COUNT']);
    expect(kodlar(belge([tek({ type: 'yes_no', options: secenek('Evet', 'Hayır', 'Belki') })]))).toEqual(['YES_NO_COUNT']);
    expect(kodlar(belge([tek({ type: 'yes_no', options: secenek('Kesinlikle', 'Asla') })]))).toEqual([]);
  });

  it('matris satırı, çoklu metin alanı, aralıklar', () => {
    expect(kodlar(belge([tek({ type: 'matrix', rows: [] })]))).toEqual(['ROWS_EMPTY']);
    expect(kodlar(belge([tek({ type: 'multi_text', fields: secenek(' ') })]))).toEqual(['FIELDS_EMPTY']);
    expect(kodlar(belge([tek({ type: 'multi', options: secenek('A', 'B'), minSelect: 3, maxSelect: 2 })]))).toEqual([
      'SELECT_RANGE',
    ]);
    expect(kodlar(belge([tek({ type: 'number', min: 10, max: 1 })]))).toEqual(['NUMBER_RANGE']);
    expect(kodlar(belge([tek({ type: 'date', minDate: '2026-12-01', maxDate: '2026-01-01' })]))).toEqual(['DATE_RANGE']);
  });

  it('anonim ankette e-posta/telefon biçimli kısa metin yalnız uyarı', () => {
    expect(sorunlar(belge([tek({ format: 'phone' })]), SINIRLAR)).toEqual([
      { level: 'warning', code: 'ANON_CONTACT_FORMAT', questionId: 'q1', number: 1 },
    ]);
    expect(kodlar(belge([tek({ format: 'phone' })], { privacy: 'named' }))).toEqual([]);
  });

  describe('mantık kuralı', () => {
    const ilk = { id: 'q1', type: 'single', text: 'Bölüm?', options: secenek('Satış', 'Üretim') };
    const kosullu = (rules: unknown[]) => ({ id: 'q2', type: 'short_text', text: 'Neden?', logic: { match: 'all', rules } });
    const bozukMu = (rules: unknown[], sorular: unknown[] = [ilk]) =>
      kodlar(belge([...sorular, kosullu(rules)])).includes('LOGIC_BROKEN');

    it('önceki soruya geçerli değerle bakan kural sağlam', () => {
      expect(bozukMu([{ questionId: 'q1', op: 'in', values: ['o1'] }])).toBe(false);
      expect(bozukMu([{ questionId: 'q1', op: 'answered' }])).toBe(false);
    });

    it('olmayan ya da SONRA gelen soruya bakan kural bozuk', () => {
      expect(bozukMu([{ questionId: 'yok', op: 'answered' }])).toBe(true);
      const doc = belge([kosullu([{ questionId: 'q1', op: 'answered' }]), ilk]);
      expect(kodlar(doc)).toContain('LOGIC_BROKEN');
    });

    it('tipe uymayan işlem, silinmiş seçenek bozuk; boş değer eksik', () => {
      expect(bozukMu([{ questionId: 'q1', op: 'gt', values: [3] }])).toBe(true);
      expect(bozukMu([{ questionId: 'q1', op: 'in', values: ['o9'] }])).toBe(true);
      expect(bozukMu([{ questionId: 'q1', op: 'in', values: [] }])).toBe(false);
      expect(kodlar(belge([ilk, kosullu([{ questionId: 'q1', op: 'in', values: [] }])]))).toContain('LOGIC_INCOMPLETE');
    });

    it('seçeneksiz Evet/Hayır sorusunda yes/no geçerli (yayındaki varsayılan)', () => {
      const eh = [{ id: 'q1', type: 'yes_no', text: 'Memnun musunuz?' }];
      expect(bozukMu([{ questionId: 'q1', op: 'in', values: ['yes'] }], eh)).toBe(false);
      expect(bozukMu([{ questionId: 'q1', op: 'in', values: ['o9'] }], eh)).toBe(true);
    });

    it('ölçekte gt/lt tek sayısal değer ister; nps 0–10 değer kümesi', () => {
      const olcek = { id: 'q1', type: 'scale5', text: 'Puan' };
      expect(bozukMu([{ questionId: 'q1', op: 'gt', values: [3] }], [olcek])).toBe(false);
      expect(bozukMu([{ questionId: 'q1', op: 'gt', values: ['x'] }], [olcek])).toBe(true);
      expect(bozukMu([{ questionId: 'q1', op: 'in', values: [6] }], [olcek])).toBe(true);
      const nps = { id: 'q1', type: 'nps', text: 'Tavsiye' };
      expect(bozukMu([{ questionId: 'q1', op: 'in', values: [0, 10] }], [nps])).toBe(false);
    });
  });
});
