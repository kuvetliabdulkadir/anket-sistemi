// Editörde "Şablondan başla": seçilen şablonun bölümleri anketin sonuna eklenir.
import { useState } from 'react';
import { LayoutTemplate, Loader2 } from 'lucide-react';
import { templatesApi, type Section } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { EmptyState, Modal, Skeleton } from '@anket/ui';
import { useTemplates } from '../queries';

export function TemplatePickModal({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (s: Section[]) => void }) {
  const { t } = useTranslation('panel');
  const { data = [], isLoading } = useTemplates();
  const [busy, setBusy] = useState<string | null>(null);

  async function pick(id: string) {
    setBusy(id);
    try {
      onPick((await templatesApi.get(id)).sections);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal open={open} title={t('editor.templatesTitle')} onClose={onClose} closeLabel={t('common:actions.close')} width={560}>
      <p className="muted step-note">{t('editor.templatesNote')}</p>
      {isLoading ? (
        <Skeleton height={120} />
      ) : data.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title={t('templates.emptyCorporate')} text={t('templates.pickerHint')} />
      ) : (
        <ul className="pick-list">
          {data.map((tpl) => (
            <li key={tpl.id}>
              <button type="button" className="pick-row" disabled={!!busy} onClick={() => pick(tpl.id)}>
                <span className="pick-row__stripe" aria-hidden="true" />
                <span className="pick-row__main">
                  <span className="pick-row__title">{tpl.name}</span>
                  <span className="pick-row__meta">{t('newSurvey.tplMeta', { count: tpl.questionCount, minutes: tpl.estimatedMinutes })}</span>
                </span>
                {busy === tpl.id && <Loader2 size={16} className="ui-spin" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
