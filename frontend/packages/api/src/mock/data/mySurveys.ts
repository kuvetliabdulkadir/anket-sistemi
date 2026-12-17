// Tanıtımdaki örnek anketler: her durumdan (taslak, planlı, aktif, bitti, arşiv) birkaç tane.
// Sahipleri tanıtım kişileri (u-ik = Ayşe Kaya, u-admin). Katılım sayıları hayalidir.
import type { SurveyDraft } from '../../surveys';
import { engagementSections } from './fillSurveys';
import { cloneSections, DEFAULT_SETTINGS, DEFAULT_THANKS, DEFAULT_WELCOME, templateContent } from './surveys';

/** Bellekte tutulan anket: ekranlara gitmeyen alanlarla birlikte */
export type StoredSurvey = SurveyDraft & {
  ownerId: string;
  createdAt: string;
  publishedAt: string | null;
  deadline: string | null;
  scheduledAt: string | null;
  invited: number;
  completed: number;
  deleted: boolean; // pasife alınmış taslak (listede görünmez)
};

const DAY = 86400000;
const at = (days: number, hour?: number) => {
  const d = new Date(Date.now() + days * DAY);
  if (hour !== undefined) d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

type Seed = Partial<StoredSurvey> & Pick<StoredSurvey, 'id' | 'ownerId' | 'title' | 'status'> & { tpl?: string };

function make(s: Seed): StoredSurvey {
  const { tpl, ...rest } = s;
  const live = s.status !== 'draft';
  return {
    subtitle: '',
    categoryId: null,
    version: 1,
    published: live,
    etag: 'e1',
    welcomeText: DEFAULT_WELCOME,
    thankYouText: DEFAULT_THANKS,
    settings: { ...DEFAULT_SETTINGS },
    sections: tpl ? cloneSections(templateContent[tpl]) : structuredClone(engagementSections),
    createdAt: at(-30),
    updatedAt: at(-2),
    publishedAt: live ? at(-25) : null,
    deadline: null,
    scheduledAt: null,
    invited: 0,
    completed: 0,
    deleted: false,
    ...rest,
  };
}

const named = { ...DEFAULT_SETTINGS, privacy: 'named' as const };

export function seedSurveys(): StoredSurvey[] {
  return [
    /* ---------- Ayşe Kaya (İK) ---------- */
    make({
      id: 'srv-1', ownerId: 'u-ik', title: 'Çalışan Bağlılık Anketi', subtitle: '2026 · 4. Çeyrek', categoryId: 'cat-1',
      status: 'active', createdAt: at(-20), publishedAt: at(-11), updatedAt: at(-6), deadline: at(3, 23), invited: 148, completed: 96,
      welcomeText: 'Çalışma ortamımızı birlikte iyileştirmek için görüşleriniz önemli. Cevaplarınız yalnız toplu sonuçlarda kullanılır.',
      thankYouText: 'Görüşleriniz İnsan Kaynakları ekibimize toplu olarak iletilecek.',
    }),
    make({
      id: 'srv-2', ownerId: 'u-ik', title: 'Yemekhane Memnuniyeti', subtitle: 'Kasım 2026', categoryId: 'cat-9',
      status: 'draft', tpl: 'tpl-cafeteria', createdAt: at(-4), updatedAt: at(-1),
    }),
    make({
      id: 'srv-4', ownerId: 'u-ik', title: 'Aylık Nabız — Ekim', categoryId: 'cat-2', status: 'active', tpl: 'tpl-pulse',
      createdAt: at(-9), publishedAt: at(-6), updatedAt: at(-6), deadline: at(1, 18), invited: 60, completed: 3, // eşik altı → kilitli
    }),
    make({
      id: 'srv-5', ownerId: 'u-ik', title: 'İşe Uyum — Yeni Başlayanlar', categoryId: 'cat-4', status: 'active', settings: named,
      createdAt: at(-14), publishedAt: at(-5), updatedAt: at(-5), deadline: at(9, 23), invited: 12, completed: 7,
    }),
    make({
      id: 'srv-6', ownerId: 'u-ik', title: 'İş Güvenliği Değerlendirmesi', categoryId: 'cat-8', status: 'scheduled', tpl: 'tpl-safety',
      createdAt: at(-3), publishedAt: at(-1), updatedAt: at(-1), scheduledAt: at(8, 9), deadline: at(22, 23), invited: 0,
    }),
    make({
      id: 'srv-7', ownerId: 'u-ik', title: 'eNPS — 3. Çeyrek', categoryId: 'cat-3', status: 'finished', tpl: 'tpl-enps', version: 2,
      createdAt: at(-110), publishedAt: at(-75), updatedAt: at(-45), deadline: at(-45, 23), invited: 180, completed: 140,
    }),
    make({
      id: 'srv-8', ownerId: 'u-ik', title: 'Eğitim Değerlendirmesi — Liderlik', categoryId: 'cat-7', status: 'finished', settings: named,
      createdAt: at(-60), publishedAt: at(-50), updatedAt: at(-36), deadline: at(-36, 23), invited: 25, completed: 22,
    }),
    make({
      id: 'srv-9', ownerId: 'u-ik', title: 'Aylık Nabız — Eylül', categoryId: 'cat-2', status: 'finished', tpl: 'tpl-pulse',
      createdAt: at(-40), publishedAt: at(-38), updatedAt: at(-24), deadline: at(-24, 18), invited: 58, completed: 4, // bitti ama kilitli
    }),
    make({
      id: 'srv-10', ownerId: 'u-ik', title: 'Öneri Kutusu 2025', categoryId: 'cat-10', status: 'archived',
      createdAt: at(-400), publishedAt: at(-390), updatedAt: at(-300), deadline: at(-360, 23), invited: 180, completed: 118,
    }),
    make({
      id: 'srv-11', ownerId: 'u-ik', title: 'Servis Güzergâhı Talepleri', categoryId: 'cat-9', status: 'draft', settings: named,
      tpl: 'tpl-cafeteria', createdAt: at(-12), updatedAt: at(-10),
    }),

    // Otomatik gönderim kuralının anketi (sürekli; davetler kuraldan gelir, son günü yok)
    make({
      id: 'srv-13', ownerId: 'u-ik', title: 'Satış Sonrası Memnuniyet', categoryId: 'cat-12', status: 'active', settings: named,
      tpl: 'tpl-dealer', createdAt: at(-70), publishedAt: at(-60), updatedAt: at(-60),
    }),

    /* ---------- Admin ---------- */
    make({
      id: 'srv-event', ownerId: 'u-admin', title: 'İşlem Memnuniyeti', categoryId: 'cat-12', status: 'active', settings: named,
      tpl: 'tpl-dealer', createdAt: at(-14), publishedAt: at(-10), updatedAt: at(-10),
    }),
    make({
      id: 'srv-3', ownerId: 'u-admin', title: 'Bayi Memnuniyeti 2026', categoryId: 'cat-11', status: 'draft', settings: named,
      tpl: 'tpl-dealer', createdAt: at(-5), updatedAt: at(-3),
    }),
    make({
      id: 'srv-12', ownerId: 'u-admin', title: 'Bayi Memnuniyeti 2025', categoryId: 'cat-11', status: 'finished', settings: named,
      tpl: 'tpl-dealer', createdAt: at(-380), publishedAt: at(-370), updatedAt: at(-340), deadline: at(-340, 23), invited: 90, completed: 64,
    }),
  ];
}
