// Panel ↔ sunucu anket kontrolü aynı mı?
//
// Kural bilerek iki yerde: panel (editor/validate.ts) uyarıyı yazarken anında gösterir, sunucu
// (surveys/survey-validate.ts) yayında son sözü söyler. İkisi ayrışırsa kullanıcı panelde "hazır"
// görüp sunucudan ret alır (ya da tersi). Bu test aynı belgeleri İKİ koddan geçirip sonuçları
// birebir karşılaştırır; biri değişip öteki unutulursa kırmızıya döner.
//
// Neden backend testi: depodaki tek test koşucusu burada (i18n-keys.spec.ts ile aynı gerekçe).
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sorunlar, type Sorun } from '../../src/modules/surveys/lib/survey-validate.js';

// Frontend dosyaları çalışma anında yüklenir: backend'in tsc'si (rootDir) klasör dışını derlemez,
// Vitest ise TypeScript'i doğrudan çalıştırır. Tipler aşağıda elle verildi.
const FRONTEND = join(process.cwd(), '..', 'frontend');
const yukle = (yol: string) => import(pathToFileURL(join(FRONTEND, yol)).href);

const { findIssues } = (await yukle('apps/panel/src/surveys/editor/validate.ts')) as {
  findIssues: (doc: unknown, limits: { thresholdFloor: number; thresholdMax: number }) => Sorun[];
};
const { seedSurveys } = (await yukle('packages/api/src/mock/data/mySurveys.ts')) as {
  seedSurveys: () => { id: string; sections: unknown[]; settings: Record<string, unknown> }[];
};
const { importedSections, templateContent } = (await yukle('packages/api/src/mock/data/surveys.ts')) as {
  importedSections: unknown[];
  templateContent: Record<string, unknown[]>;
};

const SINIR = { thresholdFloor: 5, thresholdMax: 10 };
const ANONIM = { privacy: 'anonymous', threshold: 5, refreshEvery: 5 };
const ISIMLI = { privacy: 'named', threshold: 5, refreshEvery: 5 };

type Belge = { sections: unknown[]; settings: Record<string, unknown> };

/** İki taraf da aynı sırayla aynı sorunları vermeli. */
function karsilastir(ad: string, doc: Belge) {
  const panel = findIssues(doc, SINIR).map((s) => ({ ...s }));
  const sunucu = sorunlar(doc, SINIR).map((s) => ({ ...s }));
  expect({ ad, sorunlar: sunucu }).toEqual({ ad, sorunlar: panel });
  return sunucu;
}

const tek = (q: Record<string, unknown>) => ({ id: 'q1', type: 'short_text', text: 'Soru', required: true, ...q });
const ops = (...l: string[]) => l.map((label, i) => ({ id: `o${i + 1}`, label }));
const bolum = (...questions: unknown[]) => [{ id: 's1', title: 'Genel', questions }];

/** Her sorun kodunu en az bir kez tetikleyen elle hazırlanmış belgeler. */
const ELLE: [string, Belge][] = [
  ['boş', { sections: [], settings: ANONIM }],
  ['eşik düşük', { sections: bolum(tek({})), settings: { ...ANONIM, threshold: 4 } }],
  ['eşik yüksek', { sections: bolum(tek({})), settings: { ...ANONIM, threshold: 11, refreshEvery: 11 } }],
  ['güncelleme aralığı', { sections: bolum(tek({})), settings: { ...ANONIM, threshold: 8, refreshEvery: 6 } }],
  [
    'bölüm başlığı + boş bölüm',
    {
      sections: [
        { id: 's1', title: ' ', questions: [tek({})] },
        { id: 's2', title: 'İki', questions: [] },
      ],
      settings: ANONIM,
    },
  ],
  ['boş metin + az seçenek', { sections: bolum(tek({ type: 'single', text: '', options: ops('A') })), settings: ANONIM }],
  ['boş seçenek', { sections: bolum(tek({ type: 'multi', options: ops('A', ' ') })), settings: ANONIM }],
  ['tekrarlı seçenek', { sections: bolum(tek({ type: 'dropdown', options: ops('Evet', 'EVET') })), settings: ANONIM }],
  ['evet/hayır boş', { sections: bolum(tek({ type: 'yes_no', options: ops('Evet', '') })), settings: ANONIM }],
  ['matris satırsız', { sections: bolum(tek({ type: 'matrix', rows: [] })), settings: ANONIM }],
  ['çoklu metin alanı boş', { sections: bolum(tek({ type: 'multi_text', fields: [{ id: 'f1', label: '' }] })), settings: ANONIM }],
  ['seçim aralığı', { sections: bolum(tek({ type: 'multi', options: ops('A', 'B'), minSelect: 3, maxSelect: 2 })), settings: ANONIM }],
  ['sayı aralığı', { sections: bolum(tek({ type: 'number', min: 9, max: 1 })), settings: ANONIM }],
  ['tarih aralığı', { sections: bolum(tek({ type: 'date', minDate: '2026-12-01', maxDate: '2026-01-01' })), settings: ANONIM }],
  ['anonimde telefon biçimi', { sections: bolum(tek({ format: 'phone' })), settings: ANONIM }],
  ['isimlide telefon biçimi', { sections: bolum(tek({ format: 'phone' })), settings: ISIMLI }],
  [
    'mantık: sonraki soruya bakıyor',
    {
      sections: bolum(
        tek({ id: 'q1', logic: { match: 'all', rules: [{ questionId: 'q2', op: 'answered' }] } }),
        tek({ id: 'q2' }),
      ),
      settings: ANONIM,
    },
  ],
  [
    'mantık: silinmiş seçenek, tipe uymayan işlem, geçerli kural',
    {
      sections: bolum(
        tek({ id: 'q1', type: 'single', options: ops('Satış', 'Üretim') }),
        tek({ id: 'q2', logic: { match: 'any', rules: [{ questionId: 'q1', op: 'in', values: ['o9'] }] } }),
        tek({ id: 'q3', logic: { match: 'all', rules: [{ questionId: 'q1', op: 'gt', values: [2] }] } }),
        tek({ id: 'q4', logic: { match: 'all', rules: [{ questionId: 'q1', op: 'in', values: ['o1'] }] } }),
      ),
      settings: ANONIM,
    },
  ],
  [
    'mantık: ölçek ve nps değerleri',
    {
      sections: bolum(
        tek({ id: 'q1', type: 'scale5' }),
        tek({ id: 'q2', type: 'nps' }),
        tek({ id: 'q3', logic: { match: 'all', rules: [{ questionId: 'q1', op: 'in', values: [6] }] } }),
        tek({ id: 'q4', logic: { match: 'all', rules: [{ questionId: 'q2', op: 'in', values: [0, 10] }] } }),
        tek({ id: 'q5', logic: { match: 'all', rules: [{ questionId: 'q1', op: 'lt', values: ['x'] }] } }),
      ),
      settings: ANONIM,
    },
  ],
];

describe('panel ↔ sunucu anket kontrolü', () => {
  it.each(ELLE)('%s', (ad, doc) => {
    karsilastir(ad, doc);
  });

  it('elle hazırlanan belgeler 16 sorun kodunun hepsini tetikliyor (test boş geçmesin)', () => {
    const kodlar = new Set(ELLE.flatMap(([, doc]) => sorunlar(doc, SINIR).map((s) => s.code)));
    expect(kodlar.size).toBe(16);
  });

  it('sahte API\'deki gerçekçi anket ve şablonlarda iki taraf aynı', () => {
    const belgeler: [string, Belge][] = [
      ...seedSurveys().map((s): [string, Belge] => [`anket ${s.id}`, { sections: s.sections, settings: s.settings }]),
      ...Object.entries(templateContent).map(([k, v]): [string, Belge] => [`şablon ${k}`, { sections: v, settings: ANONIM }]),
      ['excel', { sections: importedSections, settings: ISIMLI }],
    ];
    expect(belgeler.length).toBeGreaterThan(10);
    for (const [ad, doc] of belgeler) karsilastir(ad, doc);
  });
});
