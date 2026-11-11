// Rapor ekranlarının sunucu sorguları (önbellek anahtarları tek yerde).
// Gönderim seçimi (waveId) her sorgunun anahtarındadır: seçici değişince hepsi yeniden yüklenir.
import { useQuery } from '@tanstack/react-query';
import { reportsApi, type BreakdownQuery, type CommentQuery, type ReportListQuery, type RespondentQuery } from '@anket/api';

export const rqk = {
  all: ['reports'] as const,
  list: (q: ReportListQuery) => ['reports', 'list', q] as const,
  summary: (id: string, w: string | null) => ['reports', 'summary', id, w] as const,
  questions: (id: string, w: string | null) => ['reports', 'questions', id, w] as const,
  other: (id: string, qid: string, w: string | null) => ['reports', 'other', id, qid, w] as const,
  breakdown: (id: string, q: BreakdownQuery, w: string | null) => ['reports', 'breakdown', id, q, w] as const,
  comments: (id: string, q: CommentQuery, w: string | null) => ['reports', 'comments', id, q, w] as const,
  respondents: (id: string, q: RespondentQuery, w: string | null) => ['reports', 'respondents', id, q, w] as const,
  respondent: (id: string, rid: string) => ['reports', 'respondent', id, rid] as const,
  who: (id: string, qid: string, w: string | null) => ['reports', 'who', id, qid, w] as const,
};

export const useReportList = (q: ReportListQuery) =>
  useQuery({ queryKey: rqk.list(q), queryFn: () => reportsApi.list(q), placeholderData: (prev) => prev });

export const useReportSummary = (id: string, w: string | null) =>
  useQuery({ queryKey: rqk.summary(id, w), queryFn: () => reportsApi.summary(id, w), retry: false, placeholderData: (prev) => prev });

export const useQuestionResults = (id: string, w: string | null, enabled: boolean) =>
  useQuery({ queryKey: rqk.questions(id, w), queryFn: () => reportsApi.questions(id, w), enabled });

export const useOtherTexts = (id: string, qid: string, w: string | null, enabled: boolean) =>
  useQuery({ queryKey: rqk.other(id, qid, w), queryFn: () => reportsApi.otherTexts(id, qid, w), enabled });

export const useBreakdown = (id: string, q: BreakdownQuery, w: string | null) =>
  useQuery({ queryKey: rqk.breakdown(id, q, w), queryFn: () => reportsApi.breakdown(id, q, w), placeholderData: (prev) => prev });

export const useComments = (id: string, q: CommentQuery, w: string | null) =>
  useQuery({ queryKey: rqk.comments(id, q, w), queryFn: () => reportsApi.comments(id, q, w), placeholderData: (prev) => prev });

export const useRespondents = (id: string, q: RespondentQuery, w: string | null) =>
  useQuery({ queryKey: rqk.respondents(id, q, w), queryFn: () => reportsApi.respondents(id, q, w), placeholderData: (prev) => prev });

// Kişinin cevapları her açılışta loglandığı için sonuç 5 dakika taze sayılır: aynı kişiye geri dönmek yeni kayıt açmaz.
export const useRespondent = (id: string, rid: string) =>
  useQuery({ queryKey: rqk.respondent(id, rid), queryFn: () => reportsApi.respondent(id, rid), staleTime: 5 * 60 * 1000, enabled: !!rid });

export const useQuestionRespondents = (id: string, qid: string, w: string | null) =>
  useQuery({ queryKey: rqk.who(id, qid, w), queryFn: () => reportsApi.questionRespondents(id, qid, w), staleTime: 5 * 60 * 1000 });
