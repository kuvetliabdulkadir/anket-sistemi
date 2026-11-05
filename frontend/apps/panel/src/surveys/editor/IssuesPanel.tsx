// "Kontrol et" sorun listesi (sağ panelin yerine açılır). Soruna tıklayınca ilgili soruya gidilir.
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import type { Issue } from './validate';

export function IssuesPanel({ issues, onPick, onClose }: { issues: Issue[]; onPick: (i: Issue) => void; onClose: () => void }) {
  const { t } = useTranslation('panel');
  return (
    <aside className="ed-right" aria-label={t('editor.issuesTitle')}>
      <div className="ed-right__titlebar">
        <h2 className="ed-right__title">{t('editor.issuesTitle')}</h2>
        <Button variant="ghost" size="sm" onClick={onClose}>{t('common:actions.close')}</Button>
      </div>
      {issues.length === 0 ? (
        <p className="ed-ok"><CheckCircle2 size={16} aria-hidden="true" />{t('editor.noIssues')}</p>
      ) : (
        <ul className="ed-issues ed-issues--list">
          {issues.map((i, k) => (
            <li key={k} className={i.level === 'error' ? 'is-error' : 'is-warning'}>
              <button type="button" onClick={() => onPick(i)}>
                <AlertTriangle size={14} aria-hidden="true" />
                <span>
                  {i.number ? t('editor.issueAt', { n: i.number }) : i.sectionId ? t('editor.issueSection') : ''}
                  {t(`issue.${i.code}`)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{t('editor.issuesNote')}</p>
    </aside>
  );
}
