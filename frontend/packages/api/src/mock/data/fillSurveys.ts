// Doldurma tanıtımı için hayali anketler. 15 soru tipinin hepsi + koşullu soru örneği içerir.
import type { FillSurvey, Section } from '../../types';

// 1–5 ölçek için ortak etiketler
const AGREE = ['Hiç katılmıyorum', 'Katılmıyorum', 'Kararsızım', 'Katılıyorum', 'Tamamen katılıyorum'];

/** Çalışan bağlılık anketi: tüm soru tiplerini gösterir */
export const engagementSections: Section[] = [
  {
    id: 's1',
    title: 'Genel',
    questions: [
      {
        id: 'q1', type: 'scale5', required: true, reportTag: 'Bağlılık',
        text: 'İşimden genel olarak memnunum.',
        scaleLabels: { left: 'Hiç katılmıyorum', right: 'Tamamen katılıyorum' },
        valueLabels: AGREE,
      },
      {
        id: 'q2', type: 'nps', required: true,
        text: 'Özbağ\'ı çalışılacak bir yer olarak bir arkadaşınıza ne kadar önerirsiniz?',
        scaleLabels: { left: 'Hiç olası değil', right: 'Kesinlikle' },
      },
      {
        id: 'q3', type: 'single', required: true,
        text: 'Kaç yıldır Özbağ\'da çalışıyorsunuz?',
        options: [
          { id: 'o1', label: '1 yıldan az' },
          { id: 'o2', label: '1–3 yıl' },
          { id: 'o3', label: '3–5 yıl' },
          { id: 'o4', label: '5 yıldan fazla' },
        ],
      },
      {
        id: 'q4', type: 'yes_no', required: true,
        text: 'Son 6 ayda bir eğitime katıldınız mı?',
        options: [{ id: 'yes', label: 'Evet' }, { id: 'no', label: 'Hayır' }],
      },
      {
        // Koşullu soru: yalnız q4 = Evet ise görünür
        id: 'q5', type: 'star', required: false, reportTag: 'Gelişim',
        text: 'Katıldığınız eğitimi nasıl değerlendirirsiniz?',
        valueLabels: ['Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi'],
        logic: { match: 'all', rules: [{ questionId: 'q4', op: 'in', values: ['yes'] }] },
      },
    ],
  },
  {
    id: 's2',
    title: 'Yöneticim',
    questions: [
      {
        id: 'q6', type: 'matrix', required: true, reportTag: 'Yönetici',
        text: 'Yöneticinizle ilgili aşağıdaki ifadelere ne kadar katılıyorsunuz?',
        rows: [
          { id: 'r1', label: 'Bana düzenli geri bildirim verir.' },
          { id: 'r2', label: 'Fikirlerimi dinler.' },
          { id: 'r3', label: 'Ekibe adil davranır.' },
        ],
        valueLabels: AGREE,
      },
      {
        id: 'q7', type: 'semantic_diff', required: false, points: 5, reportTag: 'Yönetici',
        text: 'Yöneticinizin iletişim tarzı nasıl?',
        scaleLabels: { left: 'Mesafeli', right: 'Ulaşılabilir' },
      },
    ],
  },
  {
    id: 's3',
    title: 'Çalışma ortamı',
    questions: [
      {
        id: 'q8', type: 'multi', required: true, maxSelect: 3, allowOther: true,
        text: 'Çalışma ortamında en çok hangilerinin iyileşmesini istersiniz? (En fazla 3)',
        options: [
          { id: 'o1', label: 'Yemekhane' },
          { id: 'o2', label: 'Servis' },
          { id: 'o3', label: 'Isıtma / soğutma' },
          { id: 'o4', label: 'Aydınlatma' },
          { id: 'o5', label: 'Dinlenme alanları' },
        ],
      },
      {
        id: 'q9', type: 'ranking', required: false,
        text: 'Aşağıdaki yan hakları sizin için önemine göre sıralayın.',
        options: [
          { id: 'o1', label: 'Özel sağlık sigortası' },
          { id: 'o2', label: 'Yemek kartı' },
          { id: 'o3', label: 'Esnek çalışma saati' },
          { id: 'o4', label: 'Eğitim desteği' },
        ],
      },
      {
        id: 'q10', type: 'dropdown', required: false,
        text: 'Çoğunlukla hangi vardiyada çalışıyorsunuz?',
        options: [
          { id: 'o1', label: 'Sabah' },
          { id: 'o2', label: 'Akşam' },
          { id: 'o3', label: 'Gece' },
          { id: 'o4', label: 'Gündüz (vardiyasız)' },
        ],
      },
      {
        id: 'q11', type: 'number', required: false, min: 0, max: 240, unit: 'dk',
        text: 'İşe gelişiniz ortalama kaç dakika sürüyor?',
      },
      {
        id: 'q12', type: 'date', required: false,
        text: 'En son ne zaman yıllık izin kullandınız?',
      },
    ],
  },
  {
    id: 's4',
    title: 'Görüşleriniz',
    questions: [
      {
        id: 'q13', type: 'short_text', required: false, maxLength: 80,
        text: 'Şirketi tek kelimeyle nasıl tanımlarsınız?',
      },
      {
        id: 'q14', type: 'multi_text', required: false,
        text: 'İyileştirme önerileriniz',
        fields: [
          { id: 'f1', label: '1. öneri', required: false },
          { id: 'f2', label: '2. öneri', required: false },
        ],
      },
      {
        id: 'q15', type: 'long_text', required: false, maxLength: 1000,
        text: 'Eklemek istediğiniz başka bir şey var mı?',
      },
      {
        id: 'q16', type: 'repeat_list', required: false, minItems: 1, maxItems: 5, maxLength: 200,
        text: 'Hangi konularda eğitim almak istersiniz?',
        description: 'İstediğiniz kadar madde ekleyebilirsiniz.',
      },
    ],
  },
];

/** Son günü bugünden N gün sonrası olarak üretir */
const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString();

export const engagementSurvey: FillSurvey = {
  title: 'Çalışan Bağlılık Anketi',
  subtitle: '2026 · 4. Çeyrek',
  description:
    'Çalışma ortamımızı birlikte iyileştirmek için görüşleriniz önemli. Cevaplarınız yalnız toplu sonuçlarda kullanılır.',
  privacy: 'anonymous',
  threshold: 5,
  deadline: inDays(3),
  estimatedMinutes: 5,
  layout: 'question',
  showProgress: true,
  showNumbers: true,
  autoAdvance: true,
  showReview: false,
  thankYouText: 'Görüşleriniz İnsan Kaynakları ekibimize toplu olarak iletilecek.',
  sections: engagementSections,
};

/** Otomatik müşteri anketi: isimli + iletişim izni sorusu (K15, K17-a) */
export const customerSurvey: FillSurvey = {
  title: 'Alışveriş Deneyiminiz',
  subtitle: 'Kadıköy Bayi',
  description: 'Alışverişinizle ilgili birkaç kısa soru. Yaklaşık 1 dakika sürer.',
  privacy: 'named',
  threshold: 5,
  deadline: inDays(7),
  estimatedMinutes: 1,
  layout: 'question',
  showProgress: true,
  showNumbers: false,
  autoAdvance: true,
  showReview: false,
  contactConsent: true,
  sections: [
    {
      id: 'c1',
      title: 'Değerlendirme',
      questions: [
        {
          id: 'c_nps', type: 'nps', required: true,
          text: 'Özbağ\'ı bir yakınınıza ne kadar önerirsiniz?',
          scaleLabels: { left: 'Hiç olası değil', right: 'Kesinlikle' },
        },
        {
          id: 'c_star', type: 'star', required: true,
          text: 'Satış danışmanımızın ilgisini nasıl değerlendirirsiniz?',
          valueLabels: ['Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi'],
        },
        {
          // Koşullu takip: yıldız 1–2 (düşük) verildiğinde görünür
          id: 'c_improve', type: 'long_text', required: false, maxLength: 300,
          text: 'Deneyiminizde neyi iyileştirmemizi istersiniz?',
          logic: { match: 'all', rules: [{ questionId: 'c_star', op: 'lt', values: [3] }] },
        },
        {
          // Koşullu takip: yıldız 4–5 (yüksek) verildiğinde görünür
          id: 'c_like', type: 'long_text', required: false, maxLength: 300,
          text: 'En çok neyi beğendiniz?',
          logic: { match: 'all', rules: [{ questionId: 'c_star', op: 'gt', values: [3] }] },
        },
        {
          id: 'c_comment', type: 'long_text', required: false, maxLength: 500,
          text: 'Eklemek istediğiniz bir şey var mı?',
        },
      ],
    },
  ],
};
