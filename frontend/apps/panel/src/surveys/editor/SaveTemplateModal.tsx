// "Şablon olarak kaydet" (tasarım 5.1): ad, açıklama, kategori → "Benim şablonlarım"a eklenir.
// Önce editördeki son değişiklikler kaydedilir; şablon sunucudaki son halden oluşur.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, templatesApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { CategoryPicker } from '../CategoryPicker';
import { qk } from '../queries';

interface Props {
  open: boolean;
  surveyId: string;
  defaultName: string;
  defaultCategory: string | null;
  ensureSaved: () => Promise<boolean>;
  onClose: () => void;
  onDone: () => void;
}

export function SaveTemplateModal({ open, surveyId, defaultName, defaultCategory, ensureSaved, onClose, onDone }: Props) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  const [nameError, setNameError] = useState('');

  // Her açılışta alanları anketten doldur
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName(defaultName);
      setDescription('');
      setCategoryId(defaultCategory);
      setNameError('');
    }
  }

  const create = useMutation({
    mutationFn: async () => {
      if (!(await ensureSaved())) throw new Error('UNSAVED');
      return templatesApi.createFromSurvey({ surveyId, name: name.trim(), description: description.trim(), categoryId });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.templates });
      onDone();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'TEMPLATE_EXISTS') setNameError(t('saveTemplate.exists'));
    },
  });
  const unsaved = create.error instanceof Error && create.error.message === 'UNSAVED';
  const otherError = create.isError && !(create.error instanceof ApiError && create.error.code === 'TEMPLATE_EXISTS');

  function submit() {
    if (!name.trim()) return setNameError(t('saveTemplate.nameRequired'));
    create.mutate();
  }

  return (
    <Modal
      open={open}
      title={t('saveTemplate.title')}
      onClose={onClose}
      closeLabel={t('common:actions.close')}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common:actions.cancel')}</Button>
          <Button loading={create.isPending} onClick={submit}>{t('saveTemplate.save')}</Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="muted step-note">{t('saveTemplate.note')}</p>
        <Field label={t('saveTemplate.name')} htmlFor="tpl-name" error={nameError}>
          <input
            id="tpl-name"
            className="ui-input"
            value={name}
            maxLength={120}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              setNameError('');
            }}
          />
        </Field>
        <Field label={t('saveTemplate.description')} htmlFor="tpl-desc" hint={t('saveTemplate.descriptionHint')}>
          <textarea id="tpl-desc" className="ui-input" rows={3} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={t('newSurvey.category')} htmlFor="tpl-cat">
          <CategoryPicker id="tpl-cat" value={categoryId} onChange={setCategoryId} />
        </Field>
        {otherError && <p className="form-error" role="alert">{t(unsaved ? 'saveTemplate.unsaved' : 'saveTemplate.failed')}</p>}
      </form>
    </Modal>
  );
}
