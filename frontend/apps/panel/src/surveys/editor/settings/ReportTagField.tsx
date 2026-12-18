// Sağ panel → Rapor etiketi: listeden seçim + "+ Yeni etiket" (anket oluşturabilen herkes).
// Sunucu adı düzeltip kaydeder (ilk harf büyük); "bagimlilik" yazılırsa var olan "Bağımlılık" seçilir.
// Pasif etiket seçilemez (Ayarlar → Rapor etiketleri'nden açılır).
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, metaApi, type SurveyMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { Select } from '../../../components/Select';
import { qk } from '../../queries';

const YENI = '__yeni__';

interface Props {
  value: string | undefined;
  tags: string[];
  onChange: (tag: string | undefined) => void;
}

export function ReportTagField({ value, tags, onChange }: Props) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: () => metaApi.addReportTag(name),
    onSuccess: (r) => {
      // Listeye hemen eklenir; sunucudaki sıralı liste sonraki açılışta gelir
      qc.setQueryData<SurveyMeta>(qk.meta, (m) =>
        m && !m.reportTags.includes(r.name) ? { ...m, reportTags: [...m.reportTags, r.name].sort((a, b) => a.localeCompare(b, 'tr')) } : m,
      );
      onChange(r.name);
      setNote(r.existed ? t('editor.s.tagExisted', { name: r.name }) : null);
      setAdding(false);
      setName('');
      setErr(null);
    },
    onError: (e) => {
      const f = e instanceof ApiError ? e.fields?.name : undefined;
      setErr(t(f === 'inactive' ? 'editor.s.tagInactive' : f === 'required' ? 'editor.s.tagRequired' : 'editor.s.tagError'));
    },
  });

  if (adding) {
    return (
      <Field label={t('editor.s.reportTag')} htmlFor="s-tag-new" error={err ?? undefined}>
        <div className="row-actions">
          <input
            id="s-tag-new"
            className="ui-input"
            value={name}
            maxLength={30}
            autoFocus
            placeholder={t('editor.s.tagPlaceholder')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && name.trim()) { e.preventDefault(); add.mutate(); }
              if (e.key === 'Escape') setAdding(false);
            }}
          />
          <Button size="sm" loading={add.isPending} disabled={!name.trim()} onClick={() => add.mutate()}>{t('editor.s.tagAdd')}</Button>
          <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setErr(null); }}>{t('editor.s.tagCancel')}</Button>
        </div>
      </Field>
    );
  }

  return (
    <Field label={t('editor.s.reportTag')} htmlFor="s-tag" hint={note ?? t('editor.s.reportTagHint')}>
      <Select
        id="s-tag"
        className="ui-input"
        value={value ?? ''}
        onChange={(e) => {
          setNote(null);
          if (e.target.value === YENI) setAdding(true);
          else onChange(e.target.value || undefined);
        }}
      >
        <option value="">{t('editor.s.noTag')}</option>
        {tags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
        <option value={YENI}>{t('editor.s.tagNew')}</option>
      </Select>
    </Field>
  );
}
