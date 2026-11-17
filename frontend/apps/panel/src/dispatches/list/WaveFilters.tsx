// Gönderimler süzgeç çubuğu: durum, anket, başlangıç dönemi.
import { Select } from '../../components/Select';
import type { WavePeriod, WaveStatus } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import type { WaveParams } from './useWaveParams';

const STATUSES: WaveStatus[] = ['draft', 'scheduled', 'sending', 'completed', 'stopped'];

export function WaveFilters({ p, surveys }: { p: WaveParams; surveys: { id: string; title: string }[] }) {
  const { t } = useTranslation('panel');
  const f = (k: string) => t(`waves.filter.${k}`);
  return (
    <div className="fbar" role="search" aria-label={f('label')}>
      <Select
        className="ui-input fbar__select"
        aria-label={f('status')}
        value={p.query.status}
        onChange={(e) => p.setStatus(e.target.value as WaveStatus | 'all')}
      >
        <option value="all">{f('statusAll')}</option>
        {STATUSES.map((s) => <option key={s} value={s}>{t(`waves.status.${s}`)}</option>)}
      </Select>

      <Select
        className="ui-input fbar__select wfilter__survey"
        aria-label={f('survey')}
        value={p.query.surveyId ?? ''}
        onChange={(e) => p.setSurvey(e.target.value || undefined)}
      >
        <option value="">{f('surveyAll')}</option>
        {surveys.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
      </Select>

      <Select
        className="ui-input fbar__select"
        aria-label={f('period')}
        value={p.query.period}
        onChange={(e) => p.setPeriod(e.target.value as WavePeriod)}
      >
        <option value="all">{f('periodAll')}</option>
        <option value="30d">{f('period30d')}</option>
        <option value="90d">{f('period90d')}</option>
        <option value="year">{f('periodYear')}</option>
      </Select>

      {p.filtered && <Button variant="ghost" size="sm" onClick={p.clear}>{t('waves.clearFilters')}</Button>}
    </div>
  );
}
