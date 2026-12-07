// Gönderim ekranlarının sunucu sorguları (önbellek anahtarları tek yerde).
// "Gönderiliyor" durumunda liste ve detay 5 sn'de bir kendiliğinden yenilenir (tasarım 7.4.3).
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { wavesApi, wizardApi, type AudienceSpec, type Channel, type WaveListQuery } from '@anket/api';

const LIVE_MS = 5000;

export const wqk = {
  all: ['waves'] as const, // önek: yenilenince liste ve detaylar birlikte yenilenir
  list: (q: WaveListQuery) => ['waves', 'list', q] as const,
  detail: (id: string) => ['waves', 'detail', id] as const,
  failed: (id: string) => ['waves', 'failed', id] as const,
  recipients: (id: string) => ['waves', 'recipients', id] as const,
  deliveries: (id: string) => ['waves', 'deliveries', id] as const,
  wizard: ['wizard', 'meta'] as const,
  scope: ['wizard', 'scope'] as const,
};

export const useWaveList = (q: WaveListQuery) =>
  useQuery({
    queryKey: wqk.list(q),
    queryFn: () => wavesApi.list(q),
    placeholderData: (prev) => prev,
    refetchInterval: (query) => (query.state.data?.items.some((w) => w.status === 'sending') ? LIVE_MS : false),
  });

export const useWave = (id: string) =>
  useQuery({
    queryKey: wqk.detail(id),
    queryFn: () => wavesApi.get(id),
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === 'sending' ? LIVE_MS : false),
  });

/* ---------- Sihirbaz ---------- */

export const useWizardMeta = () => useQuery({ queryKey: wqk.wizard, queryFn: wizardApi.meta });
export const useScope = () => useQuery({ queryKey: wqk.scope, queryFn: wizardApi.scope, staleTime: 60_000 });
/** Kişi arama: 50'şer sayfa, "Daha fazla yükle" ile sonraki sayfa */
export const usePeopleSearch = (q: string, type?: string) =>
  useInfiniteQuery({
    queryKey: ['wizard', 'people', q, type],
    queryFn: ({ pageParam }) => wizardApi.people(q, type, pageParam),
    initialPageParam: 1,
    getNextPageParam: (son, hepsi) =>
      son.items.length > 0 && hepsi.reduce((n, s) => n + s.items.length, 0) < son.total ? hepsi.length + 1 : undefined,
    placeholderData: (prev) => prev,
  });
/** Kitle önizlemesi: seçim değiştikçe (bileşen 300 ms bekletir) yeniden hesaplanır */
export const useAudiencePreview = (spec: AudienceSpec, channels: Channel[], enabled: boolean) =>
  useQuery({
    queryKey: ['wizard', 'preview', spec, channels],
    queryFn: () => wizardApi.preview(spec, channels),
    enabled,
    placeholderData: (prev) => prev,
  });
