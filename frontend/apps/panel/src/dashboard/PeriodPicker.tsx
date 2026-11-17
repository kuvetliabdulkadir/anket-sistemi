// Dönem seçici: Son 30 gün / Bu çeyrek / Bu yıl / Özel aralık.
// Özel aralıkta iki tarih kutusu açılır; "Uygula" ile adrese yazılır.
import { Select } from '../components/Select';
import { useState } from 'react';
import type { DashPeriod } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';

const today = () => new Date().toLocaleDateString('sv-SE'); // yerel gün, YYYY-AA-GG

export function PeriodPicker({ value, onChange }: { value: DashPeriod; onChange: (p: DashPeriod) => void }) {
  const { t } = useTranslation('panel');
  const [custom, setCustom] = useState(value.kind === 'custom');
  const [from, setFrom] = useState(value.kind === 'custom' ? value.from : '');
  const [to, setTo] = useState(value.kind === 'custom' ? value.to : today());
  const invalid = !!from && !!to && from > to;

  return (
    <div className="period">
      <Select
        className="ui-input period__select"
        aria-label={t('dash.period.label')}
        value={custom ? 'custom' : value.kind}
        onChange={(e) => {
          const k = e.target.value as DashPeriod['kind'];
          if (k === 'custom') return setCustom(true);
          setCustom(false);
          onChange({ kind: k });
        }}
      >
        <option value="30d">{t('dash.period.30d')}</option>
        <option value="quarter">{t('dash.period.quarter')}</option>
        <option value="year">{t('dash.period.year')}</option>
        <option value="custom">{t('dash.period.custom')}</option>
      </Select>
      {custom && (
        <div className="period__range">
          <input className="ui-input" type="date" aria-label={t('dash.period.from')} max={today()} value={from} onChange={(e) => setFrom(e.target.value)} />
          <span aria-hidden="true">–</span>
          <input className="ui-input" type="date" aria-label={t('dash.period.to')} max={today()} value={to} onChange={(e) => setTo(e.target.value)} />
          <Button size="sm" variant="secondary" disabled={!from || !to || invalid} onClick={() => onChange({ kind: 'custom', from, to })}>
            {t('dash.period.apply')}
          </Button>
          {invalid && <span className="period__error" role="alert">{t('dash.period.invalid')}</span>}
        </div>
      )}
    </div>
  );
}
