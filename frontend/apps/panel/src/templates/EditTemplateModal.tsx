// "Bilgileri düzenle": şablonun adı, açıklaması ve kategorisi.
// Soruları değiştirmek için: şablonla anket başlat → editörde düzenle → yeniden şablon olarak kaydet.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, templatesApi, type TemplateSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { CategoryPicker } from '../surveys/CategoryPicker';
import { qk } from '../surveys/queries';

export function EditTemplateModal({ tpl, onClose, onDone }: { tpl: TemplateSummary | null; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [nameError, setNameError] = useState('');
  const [shownId, setShownId] = useState<string | null>(null);

  if ((tpl?.id ?? null) !== shownId) {
    setShownId(tpl?.id ?? null);
    if (tpl) {
      setName(tpl.name);
      setDescription(tpl.description);
      setCategoryId(tpl.categoryId);
      setNameError('');
    }
  }

  const save = useMutation({
    mutationFn: () => templatesApi.update(tpl!.id, { name: name.trim(), description: description.trim(), categoryId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.templates });
      onDone();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'TEMPLATE_EXISTS') setNameError(t('templates.editInfo.exists'));
    },
  });
  const otherError = save.isError && !(save.error instanceof ApiError && save.error.code === 'TEMPLATE_EXISTS');

  function submit() {
    if (!name.trim()) return setNameError(t('saveTemplate.nameRequired'));
    save.mutate();
  }

  return (
    <Modal
      open={!!tpl}
      title={t('templates.editInfo.title')}
      onClose={() => !save.isPending && onClose()}
      closeLabel={t('common:actions.close')}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>{t('common:actions.cancel')}</Button>
          <Button loading={save.isPending} onClick={submit}>{t('saveTemplate.save')}</Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label={t('saveTemplate.name')} htmlFor="edit-tpl-name" error={nameError}>
          <input
            id="edit-tpl-name"
            className="ui-input"
            value={name}
            maxLength={80}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              setNameError('');
            }}
          />
        </Field>
        <Field label={t('saveTemplate.description')} htmlFor="edit-tpl-desc" hint={t('saveTemplate.descriptionHint')}>
          <textarea id="edit-tpl-desc" className="ui-input" rows={3} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={t('newSurvey.category')} htmlFor="edit-tpl-cat">
          <CategoryPicker id="edit-tpl-cat" value={categoryId} onChange={setCategoryId} />
        </Field>
        {otherError && <p className="form-error" role="alert">{t('templates.editInfo.failed')}</p>}
      </form>
    </Modal>
  );
}
