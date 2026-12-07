// Rapor erişimi modu seçimi (Standart / Özel): yeni anket penceresi ve rapor erişimi çekmecesi kullanır.
import type { ReportAccessMode } from '@anket/api';
import { useTranslation } from '@anket/i18n';

const MODLAR: ReportAccessMode[] = ['standard', 'restricted'];

export function ReportAccessModeField({
  value,
  onChange,
  name,
}: {
  value: ReportAccessMode;
  onChange: (m: ReportAccessMode) => void;
  name: string;
}) {
  const { t } = useTranslation('panel');
  return (
    <fieldset className="ra-mode">
      <legend className="ra-mode__legend">{t('reportAccess.title')}</legend>
      {MODLAR.map((m) => (
        <label key={m} className={'ra-mode__opt' + (value === m ? ' is-on' : '')}>
          <input type="radio" name={name} checked={value === m} onChange={() => onChange(m)} />
          <span>
            <strong>{t(`reportAccess.mode.${m}`)}</strong>
            <span className="muted small">{t(`reportAccess.mode.${m}Text`)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
