// "Kullan" (tasarım 7.3 Akış): anket adı sorulur (şablon adıyla ön dolu) → yeni taslak → editör.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { surveysApi, type TemplateSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { CategoryPicker } from '../surveys/CategoryPicker';
import { qk } from '../surveys/queries';

export function UseTemplateModal({ tpl, onClose }: { tpl: TemplateSummary | null; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [shownId, setShownId] = useState<string | null>(null);

  // Her açılışta şablondan doldur
  if ((tpl?.id ?? null) !== shownId) {
    setShownId(tpl?.id ?? null);
    if (tpl) {
      setTitle(tpl.name);
      setCategoryId(tpl.categoryId);
      setError('');
    }
  }

  const create = useMutation({
    mutationFn: () => surveysApi.create({ title: title.trim(), categoryId, source: { kind: 'template', templateId: tpl!.id } }),
    onSuccess: ({ id }) => {
      qc.invalidateQueries({ queryKey: qk.surveys });
      navigate(`/anketler/${id}/duzenle`);
    },
  });

  function submit() {
    if (!title.trim()) return setError(t('templates.useTpl.nameRequired'));
    create.mutate();
  }

  return (
    <Modal
      open={!!tpl}
      title={t('templates.useTpl.title')}
      onClose={() => !create.isPending && onClose()}
      closeLabel={t('common:actions.close')}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>{t('common:actions.cancel')}</Button>
          <Button loading={create.isPending} onClick={submit}>{t('templates.useTpl.submit')}</Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="muted step-note">{t('templates.useTpl.note', { name: tpl?.name ?? '' })}</p>
        <Field label={t('templates.useTpl.name')} htmlFor="use-tpl-name" error={error}>
          <input
            id="use-tpl-name"
            className="ui-input"
            value={title}
            maxLength={120}
            autoFocus
            onChange={(e) => {
              setTitle(e.target.value);
              setError('');
            }}
          />
        </Field>
        <Field label={t('newSurvey.category')} htmlFor="use-tpl-cat">
          <CategoryPicker id="use-tpl-cat" value={categoryId} onChange={setCategoryId} />
        </Field>
        {create.isError && <p className="form-error" role="alert">{t('templates.useTpl.failed')}</p>}
      </form>
    </Modal>
  );
}
