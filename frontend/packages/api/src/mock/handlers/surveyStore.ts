// Sahte API'nin anket deposu (bellekte; sayfa yenilenince başa döner).
// Oluşturucu (surveys.ts) ve Anketlerim (surveyList.ts) işleyicileri bu depoyu paylaşır.
import { HttpResponse } from 'msw';
import type { SurveyDraft, SurveySummary } from '../../surveys';
import { seedSurveys, type StoredSurvey } from '../data/mySurveys';
import { currentUser } from './panel';

export const surveys: StoredSurvey[] = seedSurveys();

export const notFound = () => HttpResponse.json({ code: 'SURVEY_NOT_FOUND' }, { status: 404 });
export const forbidden = () => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
export const newEtag = () => crypto.randomUUID().slice(0, 8);

/** Kişinin kendi (silinmemiş) anketi; değilse undefined. Başkasının anketi "bulunamadı" sayılır (K2). */
export function own(id: string): StoredSurvey | undefined {
  return surveys.find((s) => s.id === id && s.ownerId === currentUser().id && !s.deleted);
}

export function mine(): StoredSurvey[] {
  return surveys.filter((s) => s.ownerId === currentUser().id && !s.deleted);
}

/** Editöre giden hali: sunucu iç alanları dışarı verilmez */
export function view(s: StoredSurvey): SurveyDraft {
  const { ownerId: _o, createdAt: _c, publishedAt: _p, deadline: _d, scheduledAt: _s, invited: _i, completed: _k, deleted: _x, ...draft } = s;
  return draft;
}

/** Anonim ve tamamlanan eşik altında → sonuçlar kilitli */
export function isLocked(s: StoredSurvey): boolean {
  return s.status !== 'draft' && s.status !== 'scheduled' && s.settings.privacy === 'anonymous' && s.completed < s.settings.threshold;
}

export function summary(s: StoredSurvey): SurveySummary {
  const locked = isLocked(s);
  const hasWave = s.status === 'active' || s.status === 'finished' || s.status === 'archived';
  return {
    id: s.id,
    title: s.title,
    categoryId: s.categoryId,
    status: s.status,
    version: s.version,
    questionCount: s.sections.reduce((n, sec) => n + sec.questions.length, 0),
    privacy: s.settings.privacy,
    // Kilitliyken sayılar hiç gönderilmez (K16)
    participation: hasWave && !locked ? { invited: s.invited, completed: s.completed } : null,
    locked,
    deadline: s.deadline,
    scheduledAt: s.scheduledAt,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

export const touch = (s: StoredSurvey) => {
  s.updatedAt = new Date().toISOString();
};
