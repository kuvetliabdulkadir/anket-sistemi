// Editör üst barı (tasarım 5.1): geri, anket adı, durum, kayıt göstergesi, sekmeler, eylem butonları.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, ArrowLeft, Check, Loader2 } from 'lucide-react';
import type { SurveyStatus } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { StatusBadge } from '../StatusBadge';
import type { SaveStatus } from './useAutosave';

export type EditorTab = 'edit' | 'logic' | 'settings';

interface Props {
  title: string;
  onTitle: (v: string) => void;
  status: SurveyStatus;
  version: number;
  published: boolean;
  save: { status: SaveStatus; savedAt: string | null; flush: () => void };
  tab: EditorTab;
  onTab: (t: EditorTab) => void;
  actions: ReactNode; // sağdaki butonlar (Önizle, Kontrol et, Gönderime geç…)
}

export function TopBar({ title, onTitle, status, version, published, save, tab, onTab, actions }: Props) {
  const { t } = useTranslation('panel');
  return (
    // Tek sıra: solda geri + ad + durum + kayıt, ortada sekmeler, sağda eylemler
    <header className="ed-top">
      <div className="ed-top__left">
        <Link to="/anketler" className="ed-back" aria-label={t('menu.surveys')} title={t('menu.surveys')}>
          <ArrowLeft size={18} />
        </Link>
        <div className="ed-top__titles">
          <input
            className="ed-title"
            value={title}
            readOnly={published}
            maxLength={120}
            aria-label={t('newSurvey.name')}
            onChange={(e) => onTitle(e.target.value)}
          />
          <div className="ed-top__meta">
            {published ? (
              <span className="ui-badge ui-badge--success">{t('editor.publishedVersion', { n: version })}</span>
            ) : (
              <>
                <StatusBadge status={status} />
                {version > 1 && <span className="muted small">{t('surveys.version', { n: version })}</span>}
              </>
            )}
            <SaveIndicator {...save} />
          </div>
        </div>
      </div>

      <div className="seg ed-top__tabs" role="tablist" aria-label={t('editor.tabs')}>
        {(['edit', 'logic', 'settings'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={'seg__btn' + (tab === k ? ' is-active' : '')} onClick={() => onTab(k)}>
            {t(`editor.tab.${k}`)}
          </button>
        ))}
      </div>

      <div className="ed-top__actions">{actions}</div>
    </header>
  );
}

function SaveIndicator({ status, savedAt, flush }: Props['save']) {
  const { t } = useTranslation('panel');
  if (status === 'saving') {
    return <span className="ed-save"><Loader2 size={14} className="ui-spin" aria-hidden="true" />{t('editor.save.saving')}</span>;
  }
  if (status === 'saved' && savedAt) {
    return (
      <span className="ed-save">
        <Check size={14} aria-hidden="true" />
        {t('editor.save.saved', { time: formatDate(savedAt, { hour: '2-digit', minute: '2-digit' }) })}
      </span>
    );
  }
  if (status === 'error' || status === 'conflict') {
    return (
      <span className="ed-save is-error" role="alert">
        <AlertTriangle size={14} aria-hidden="true" />
        {t('editor.save.failed')}
        {status === 'error' && <button type="button" className="link-btn" onClick={flush}>{t('error.retry')}</button>}
      </span>
    );
  }
  return null;
}
