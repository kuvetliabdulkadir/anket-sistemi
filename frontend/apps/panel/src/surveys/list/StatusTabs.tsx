// Durum sekmeleri (Tümü · Taslak · Planlı · Aktif · Bitti), sayılarıyla. Arşiv en sağda ayrı durur.
// Oklarla sekmeler arasında gezilir (WAI-ARIA tablist). Mobilde yatay kaydırılır.
import type { KeyboardEvent } from 'react';
import { Archive } from 'lucide-react';
import type { SurveyTab } from '@anket/api';
import { useTranslation } from '@anket/i18n';

const MAIN: SurveyTab[] = ['all', 'draft', 'scheduled', 'active', 'finished'];
const ALL: SurveyTab[] = [...MAIN, 'archived'];

interface Props {
  value: SurveyTab;
  counts?: Record<SurveyTab, number>;
  onChange: (tab: SurveyTab) => void;
}

export function StatusTabs({ value, counts, onChange }: Props) {
  const { t } = useTranslation('panel');

  function onKeyDown(e: KeyboardEvent) {
    const i = ALL.indexOf(value);
    const next = e.key === 'ArrowRight' ? ALL[(i + 1) % ALL.length] : e.key === 'ArrowLeft' ? ALL[(i - 1 + ALL.length) % ALL.length] : null;
    if (!next) return;
    e.preventDefault();
    onChange(next);
    // Odak yeni sekmeye geçer
    requestAnimationFrame(() => document.getElementById(`stab-${next}`)?.focus());
  }

  const tab = (s: SurveyTab) => (
    <button
      key={s}
      id={`stab-${s}`}
      type="button"
      role="tab"
      aria-selected={value === s}
      tabIndex={value === s ? 0 : -1}
      className={'stabs__tab' + (value === s ? ' is-active' : '') + (s === 'archived' ? ' stabs__tab--archive' : '')}
      onClick={() => onChange(s)}
    >
      {s === 'archived' && <Archive size={14} aria-hidden="true" />}
      {t(`surveys.tabs.${s}`)}
      {counts && <span className="stabs__count">{counts[s]}</span>}
    </button>
  );

  return (
    <div className="stabs" role="tablist" aria-label={t('surveys.tabsLabel')} onKeyDown={onKeyDown}>
      {MAIN.map(tab)}
      <span className="spacer" />
      {tab('archived')}
    </div>
  );
}
