// Anket ekranlarının ortak sunucu sorguları (önbellek anahtarları tek yerde).
import { useQuery } from '@tanstack/react-query';
import { categoriesApi, metaApi, surveyListApi, surveysApi, templatesApi, type SurveyListQuery } from '@anket/api';

export const qk = {
  surveys: ['surveys'] as const, // önek: yenilenince aşağıdaki iki anahtar da yenilenir
  surveyList: (q: SurveyListQuery) => ['surveys', 'search', q] as const,
  surveyDetail: (id: string) => ['surveys', 'detail', id] as const,
  survey: (id: string) => ['survey', id] as const,
  categories: ['categories'] as const,
  templates: ['templates'] as const,
  library: ['library'] as const,
  meta: ['meta', 'survey'] as const,
  reportAccess: (id: string) => ['survey', id, 'report-access'] as const,
};

export const useMySurveys = () => useQuery({ queryKey: qk.surveys, queryFn: surveysApi.list });
export const useSurveyList = (q: SurveyListQuery) =>
  useQuery({ queryKey: qk.surveyList(q), queryFn: () => surveyListApi.query(q), placeholderData: (prev) => prev });
export const useSurveyDetail = (id: string) =>
  useQuery({ queryKey: qk.surveyDetail(id), queryFn: () => surveyListApi.detail(id), retry: false });
export const useCategories = () => useQuery({ queryKey: qk.categories, queryFn: categoriesApi.list, staleTime: 5 * 60_000 });
export const useTemplates = () => useQuery({ queryKey: qk.templates, queryFn: templatesApi.list });
export const useSurveyMeta = () => useQuery({ queryKey: qk.meta, queryFn: metaApi.survey, staleTime: Infinity });

// Rapor erişimi (yalnız sahip): mod + liste ve eklenebilecek kişiler
export const useReportAccess = (id: string) =>
  useQuery({ queryKey: qk.reportAccess(id), queryFn: () => surveysApi.reportAccess(id), retry: false });
export const useReportAccessCandidates = (id: string, q: string, enabled: boolean) =>
  useQuery({
    queryKey: [...qk.reportAccess(id), 'candidates', q] as const,
    queryFn: () => surveysApi.reportAccessCandidates(id, q),
    enabled,
    placeholderData: (prev) => prev,
  });
