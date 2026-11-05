// Gönderimler süzgeçleri adres çubuğunda tutulur (?durum=gonderiliyor&anket=srv-1&donem=30d).
import { useSearchParams } from 'react-router';
import type { WaveListQuery, WavePeriod, WaveStatus } from '@anket/api';

// Adresteki Türkçe değer ↔ API değeri
const STATUS: Record<string, WaveStatus> = {
  taslak: 'draft', planli: 'scheduled', gonderiliyor: 'sending', tamamlandi: 'completed', durduruldu: 'stopped',
};
const STATUS_SLUG = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [v, k])) as Record<WaveStatus, string>;
const PERIODS: WavePeriod[] = ['30d', '90d', 'year'];

export function useWaveParams() {
  const [sp, setSp] = useSearchParams();
  const period = sp.get('donem') as WavePeriod | null;
  const query: WaveListQuery = {
    status: STATUS[sp.get('durum') ?? ''] ?? 'all',
    surveyId: sp.get('anket') ?? undefined,
    period: period && PERIODS.includes(period) ? period : 'all',
  };

  /** Tek süzgeci değiştirir; boş değer adresten silinir */
  function set(key: string, value: string | undefined) {
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }

  return {
    query,
    filtered: query.status !== 'all' || !!query.surveyId || query.period !== 'all',
    setStatus: (s: WaveStatus | 'all') => set('durum', s === 'all' ? undefined : STATUS_SLUG[s]),
    setSurvey: (id: string | undefined) => set('anket', id),
    setPeriod: (p: WavePeriod) => set('donem', p === 'all' ? undefined : p),
    clear: () => setSp(new URLSearchParams(), { replace: true }),
  };
}

export type WaveParams = ReturnType<typeof useWaveParams>;
