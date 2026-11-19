// Anket oluşturucu tanıtımı için hayali veri: kategoriler, şablonlar, soru bankası.
// Örnek anketler mySurveys.ts'te.
import { CATEGORY_COLORS, type Category, type LibraryItem, type SurveySettings, type TemplateSummary } from '../../surveys';
import type { Question, Section } from '../../types';
import { engagementSections } from './fillSurveys';

/** Şablon kategorileri (tasarım 7.3); renk hazır paletten sırayla */
export const seedCategories: Category[] = [
  'Çalışan bağlılığı', 'Nabız', 'eNPS', 'İşe uyum', 'Çıkış', 'Yöneticiye geri bildirim',
  'Eğitim', 'İş güvenliği', 'Yemekhane ve servis', 'Öneri', 'Bayi memnuniyeti', 'Müşteri memnuniyeti',
].map((name, i) => ({ id: `cat-${i + 1}`, name, color: CATEGORY_COLORS[i % CATEGORY_COLORS.length] }));

export const DEFAULT_SETTINGS: SurveySettings = {
  privacy: 'anonymous',
  threshold: 5,
  refreshEvery: 5,
  layout: 'question',
  showProgress: true,
  showNumbers: true,
  autoAdvance: true,
  showReview: false,
  defaultDays: 14,
  estimatedMinutes: null,
  singleDevice: true,
  takeover: 'sms',
};

export const DEFAULT_WELCOME = 'Görüşleriniz bizim için önemli. Anket birkaç dakika sürer.';
export const DEFAULT_THANKS = 'Katılımınız için teşekkür ederiz.';

const AGREE = ['Hiç katılmıyorum', 'Katılmıyorum', 'Kararsızım', 'Katılıyorum', 'Tamamen katılıyorum'];
const agree = (id: string, text: string, required = true): Question => ({
  id, type: 'scale5', text, required,
  scaleLabels: { left: AGREE[0], right: AGREE[4] }, valueLabels: AGREE,
});
const opts = (...labels: string[]) => labels.map((label, i) => ({ id: `o${i + 1}`, label }));

/** Şablon içerikleri (kimlikler anket oluşturulurken yenilenir) */
export const templateContent: Record<string, Section[]> = {
  'tpl-engagement': engagementSections,
  'tpl-pulse': [
    {
      id: 's1', title: 'Bu ay',
      questions: [
        agree('q1', 'Bu ay işimde kendimi verimli hissettim.'),
        agree('q2', 'Ekibimden yeterli destek aldım.'),
        { id: 'q3', type: 'long_text', text: 'Bu ay sizi en çok ne zorladı?', required: false, maxLength: 500 },
      ],
    },
  ],
  'tpl-enps': [
    {
      id: 's1', title: 'Genel',
      questions: [
        { id: 'q1', type: 'nps', text: 'Şirketimizi çalışılacak bir yer olarak bir arkadaşınıza ne kadar önerirsiniz?', required: true, scaleLabels: { left: 'Hiç olası değil', right: 'Kesinlikle' } },
        { id: 'q2', type: 'long_text', text: 'Puanınızın en önemli nedeni nedir?', required: false, maxLength: 500 },
      ],
    },
  ],
  'tpl-cafeteria': [
    {
      id: 's1', title: 'Yemekhane',
      questions: [
        { id: 'q1', type: 'star', text: 'Yemeklerin lezzetini nasıl değerlendirirsiniz?', required: true, valueLabels: ['Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi'] },
        { id: 'q2', type: 'star', text: 'Yemekhanenin temizliğini nasıl değerlendirirsiniz?', required: true, valueLabels: ['Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi'] },
        { id: 'q3', type: 'multi', text: 'Hangi günlerde yemekhaneyi kullanıyorsunuz?', required: false, options: opts('Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma') },
      ],
    },
    {
      id: 's2', title: 'Servis',
      questions: [
        { id: 'q4', type: 'yes_no', text: 'Personel servisini kullanıyor musunuz?', required: true, options: [{ id: 'yes', label: 'Evet' }, { id: 'no', label: 'Hayır' }] },
        {
          id: 'q5', type: 'scale5', text: 'Servisler zamanında geliyor.', required: false,
          scaleLabels: { left: AGREE[0], right: AGREE[4] }, valueLabels: AGREE,
          logic: { match: 'all', rules: [{ questionId: 'q4', op: 'in', values: ['yes'] }] },
        },
      ],
    },
  ],
  'tpl-safety': [
    {
      id: 's1', title: 'İş güvenliği',
      questions: [
        agree('q1', 'Çalıştığım alanda kendimi güvende hissediyorum.'),
        agree('q2', 'Kişisel koruyucu donanımlar yeterli ve erişilebilir.'),
        { id: 'q3', type: 'yes_no', text: 'Son 3 ayda ramak kala bir olay yaşadınız mı?', required: true, options: [{ id: 'yes', label: 'Evet' }, { id: 'no', label: 'Hayır' }] },
        { id: 'q4', type: 'long_text', text: 'İş güvenliği için önerileriniz', required: false, maxLength: 1000 },
      ],
    },
  ],
  'tpl-dealer': [
    {
      id: 's1', title: 'Bayi değerlendirmesi',
      questions: [
        { id: 'q1', type: 'nps', text: 'Özbağ ile çalışmayı başka bir işletmeye ne kadar önerirsiniz?', required: true, scaleLabels: { left: 'Hiç olası değil', right: 'Kesinlikle' } },
        {
          id: 'q2', type: 'matrix', text: 'Aşağıdaki konularda memnuniyetinizi değerlendirin.', required: true,
          rows: opts('Teslimat süresi', 'Ürün kalitesi', 'Satış temsilcisi ilgisi', 'Ödeme koşulları'),
          valueLabels: ['Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi'],
        },
        { id: 'q3', type: 'long_text', text: 'Eklemek istedikleriniz', required: false, maxLength: 1000 },
        { id: 'q4', type: 'repeat_list', text: 'Sizce hangi konularda gelişmeliyiz?', required: false, minItems: 1, maxItems: 5, maxLength: 200 },
      ],
    },
  ],
};

export const seedTemplates: Omit<TemplateSummary, 'owned'>[] = [
  { id: 'tpl-engagement', name: 'Çalışan Bağlılık Anketi', description: 'Genel memnuniyet, yönetici ilişkisi ve çalışma ortamı. 15 soru tipinin hepsini içerir.', categoryId: 'cat-1', scope: 'corporate', questionCount: 15, estimatedMinutes: 5, suggestedPrivacy: 'anonymous' },
  { id: 'tpl-pulse', name: 'Aylık Nabız', description: 'Her ay tekrarlanan 3 soruluk kısa anket.', categoryId: 'cat-2', scope: 'corporate', questionCount: 3, estimatedMinutes: 1, suggestedPrivacy: 'anonymous' },
  { id: 'tpl-enps', name: 'eNPS', description: 'Çalışan tavsiye skoru ve nedeni.', categoryId: 'cat-3', scope: 'corporate', questionCount: 2, estimatedMinutes: 1, suggestedPrivacy: 'anonymous' },
  { id: 'tpl-cafeteria', name: 'Yemekhane ve Servis', description: 'Yemek, temizlik ve personel servisi değerlendirmesi.', categoryId: 'cat-9', scope: 'corporate', questionCount: 5, estimatedMinutes: 2, suggestedPrivacy: 'anonymous' },
  { id: 'tpl-safety', name: 'İş Güvenliği Değerlendirmesi', description: 'Güvenlik algısı, koruyucu donanım ve ramak kala olaylar.', categoryId: 'cat-8', scope: 'corporate', questionCount: 4, estimatedMinutes: 2, suggestedPrivacy: 'anonymous' },
  { id: 'tpl-dealer', name: 'Bayi Memnuniyeti', description: 'Teslimat, kalite ve satış temsilcisi değerlendirmesi.', categoryId: 'cat-11', scope: 'corporate', questionCount: 3, estimatedMinutes: 2, suggestedPrivacy: 'named' },
];

/** Excel'den içe aktarılınca oluşan sorular (tanıtımda dosya içeriği okunmaz, bu örnek gelir) */
export const importedSections: Section[] = [
  {
    id: 's1', title: 'Eğitim içeriği',
    questions: [
      agree('q1', 'Eğitimin içeriği işimle ilgiliydi.'),
      agree('q2', 'Eğitim süresi yeterliydi.'),
      { id: 'q3', type: 'single', text: 'Eğitim hangi biçimde yapıldı?', required: true, options: opts('Sınıf', 'Çevrim içi', 'Uygulamalı') },
    ],
  },
  {
    id: 's2', title: 'Eğitmen',
    questions: [
      agree('q4', 'Eğitmen konuya hâkimdi.'),
      agree('q5', 'Sorularıma yeterli cevap aldım.'),
      { id: 'q6', type: 'star', text: 'Eğitmeni genel olarak nasıl değerlendirirsiniz?', required: true, valueLabels: ['Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi'] },
    ],
  },
  {
    id: 's3', title: 'Genel',
    questions: [
      { id: 'q7', type: 'nps', text: 'Bu eğitimi bir çalışma arkadaşınıza ne kadar önerirsiniz?', required: true, scaleLabels: { left: 'Hiç olası değil', right: 'Kesinlikle' } },
      { id: 'q8', type: 'long_text', text: 'Eğitimin geliştirilmesi için önerileriniz', required: false, maxLength: 1000 },
    ],
  },
];

/** Soru bankası */
export const seedLibrary: LibraryItem[] = [
  { id: 'lib-1', scope: 'corporate', question: { id: 'l1', type: 'nps', text: 'Şirketimizi çalışılacak bir yer olarak bir arkadaşınıza ne kadar önerirsiniz?', required: true, scaleLabels: { left: 'Hiç olası değil', right: 'Kesinlikle' } } },
  { id: 'lib-2', scope: 'corporate', question: agree('l2', 'İşimden genel olarak memnunum.') },
  { id: 'lib-3', scope: 'corporate', question: agree('l3', 'Yöneticim bana düzenli geri bildirim verir.') },
  { id: 'lib-4', scope: 'corporate', question: { id: 'l4', type: 'single', text: 'Hangi birimde çalışıyorsunuz?', required: true, options: opts('Üretim', 'Satış', 'Yönetim', 'Lojistik') } },
  { id: 'lib-5', scope: 'corporate', question: { id: 'l5', type: 'long_text', text: 'Eklemek istediğiniz başka bir şey var mı?', required: false, maxLength: 1000 } },
  { id: 'lib-6', scope: 'mine', question: agree('l6', 'Çalışma saatlerim özel hayatıma yeterli zaman bırakıyor.') },
];

/** Kaynak bölümlerin kopyası: soru/bölüm kimlikleri yenilenir, mantık kuralları yeni kimliklere bağlanır */
export function cloneSections(sections: Section[]): Section[] {
  const map = new Map<string, string>();
  const nid = (p: string) => `${p}-${crypto.randomUUID().slice(0, 8)}`;
  sections.forEach((s) => s.questions.forEach((q) => map.set(q.id, nid('q'))));
  return sections.map((s) => ({
    id: nid('s'),
    title: s.title,
    questions: s.questions.map((q) => {
      const copy: Question = structuredClone(q);
      copy.id = map.get(q.id)!;
      if (copy.logic) {
        copy.logic.rules = copy.logic.rules.map((r) => ({ ...r, questionId: map.get(r.questionId) ?? r.questionId }));
      }
      return copy;
    }),
  }));
}
