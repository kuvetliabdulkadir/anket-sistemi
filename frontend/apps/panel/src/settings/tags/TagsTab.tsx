// Rapor etiketleri sekmesi (tasarım 7.9-9): soru boyutları (Bağlılık, Yönetici, Ücret…). Ekle, yeniden adlandır, pasife al.
// Pasif etiket yeni sorularda seçilemez; eski sorularda ve raporlarda kalır. Liste oluşturucunun "Rapor etiketi" alanını besler.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Plus, Tags, X } from 'lucide-react';
import { ApiError, reportTagsApi, type ReportTag } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, Field, Skeleton } from '@anket/ui';
import { useToast } from '../../toast';
import { SettingsCard } from '../SettingsCard';

const KEY = ['settings', 'tags'] as const;

export function TagsTab() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: KEY, queryFn: reportTagsApi.list });
  const [name, setName] = useState('');
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const done = (msg: string) => {
    qc.invalidateQueries({ queryKey: KEY });
    qc.invalidateQueries({ queryKey: ['meta', 'survey'] }); // oluşturucudaki etiket listesi
    toast(msg);
  };
  const fail = (e: unknown) => setErr(t(e instanceof ApiError && e.fields?.name === 'taken' ? 'set.tags.taken' : 'set.err.save'));
  const add = useMutation({ mutationFn: () => reportTagsApi.create(name), onSuccess: (x) => { setName(''); setErr(null); done(t('set.tags.added', { name: x.name })); }, onError: fail });
  const upd = useMutation({
    mutationFn: (x: { tag: ReportTag; name: string; active: boolean }) => reportTagsApi.update(x.tag.id, { name: x.name, active: x.active }),
    onSuccess: (x) => { setEdit(null); setErr(null); done(t('set.tags.saved', { name: x.name })); },
    onError: fail,
  });
  const list = [...(q.data ?? [])].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'tr'));

  return (
    <SettingsCard title={t('set.tags.title')} desc={t('set.tags.desc')}>
      <form className="setadd" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(); }}>
        <Field label={t('set.tags.new')} htmlFor="tg-new" error={!edit && err ? err : undefined}>
          <input id="tg-new" className="ui-input" value={name} maxLength={30} onChange={(e) => { setName(e.target.value); setErr(null); }} />
        </Field>
        <Button type="submit" variant="secondary" icon={Plus} disabled={!name.trim()} loading={add.isPending}>{t('set.tags.add')}</Button>
      </form>
      {q.isLoading ? <Skeleton height={160} /> : !list.length ? <EmptyState icon={Tags} title={t('set.tags.empty')} /> : (
        <ul className="setlist">
          {list.map((x) => (
            <li key={x.id} className={'setlist__row' + (x.active ? '' : ' is-dim')}>
              {edit?.id === x.id ? (
                <form className="setlist__main setinline" onSubmit={(e) => { e.preventDefault(); upd.mutate({ tag: x, name: edit.name, active: x.active }); }}>
                  <input className="ui-input" value={edit.name} maxLength={30} autoFocus aria-label={t('set.tags.rename')} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                  <button type="submit" className="icon-btn" aria-label={t('set.save')}><Check size={16} /></button>
                  <button type="button" className="icon-btn" aria-label={t('set.cancel')} onClick={() => { setEdit(null); setErr(null); }}><X size={16} /></button>
                  {err && <span className="ui-field__error" role="alert">{err}</span>}
                </form>
              ) : (
                <div className="setlist__main">
                  <strong>{x.name}</strong>
                  <span className="setlist__meta"><span>{t('set.tags.used', { count: x.questionCount })}</span></span>
                </div>
              )}
              {!x.active && <Badge>{t('set.inactive')}</Badge>}
              {edit?.id !== x.id && (
                <div className="row-actions">
                  <button type="button" className="icon-btn" aria-label={t('set.tags.renameN', { name: x.name })} onClick={() => setEdit({ id: x.id, name: x.name })}><Pencil size={15} /></button>
                  <Button size="sm" variant="ghost" onClick={() => upd.mutate({ tag: x, name: x.name, active: !x.active })}>{t(x.active ? 'set.deactivate' : 'set.activate')}</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
