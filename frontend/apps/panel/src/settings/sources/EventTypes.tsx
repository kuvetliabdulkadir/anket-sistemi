// "İşlem türleri": Excel'den gelen kurum türlerini listeler, yeniden adlandırır, kullanılmıyorsa siler.
// Kural ya da olay bağlıysa silme düğmesi pasif (sunucu da 409 verir).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { ApiError, eventTypesApi, type CustomEventType } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { Note } from '../../components/formBits';

const KEY = ['settings', 'event-types'] as const;

export function EventTypes() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: eventTypesApi.list });
  const [edit, setEdit] = useState<{ id: string; label: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Tür adı olay seçicilerinde de göründüğü için meta da tazelenir.
  const done = () => { qc.invalidateQueries({ queryKey: KEY }); qc.invalidateQueries({ queryKey: ['automations'] }); };
  const fail = (e: unknown, conflict: string) => setErr(t(e instanceof ApiError && e.status === 409 ? conflict : 'set.err.save'));

  const rename = useMutation({
    mutationFn: () => eventTypesApi.rename(edit!.id, edit!.label.trim()),
    onSuccess: () => { setEdit(null); setErr(null); done(); },
    onError: (e) => fail(e, 'set.evt.nameTaken'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => eventTypesApi.remove(id),
    onSuccess: () => { setErr(null); done(); },
    onError: (e) => fail(e, 'set.evt.inUse'),
  });

  if (q.isLoading) return null;
  const list = q.data ?? [];
  if (!list.length) return <p className="muted small">{t('set.evt.empty')}</p>;
  const used = (x: CustomEventType) => x.ruleCount > 0 || x.eventCount > 0;

  return (
    <div className="pform">
      {err && <Note tone="error">{err}</Note>}
      <ul className="evtypes">
        {list.map((x) => (
          <li key={x.id} className="evtypes__row">
            {edit?.id === x.id ? (
              <>
                <input className="ui-input" aria-label={t('set.evt.name')} value={edit.label} maxLength={80} onChange={(e) => setEdit({ id: x.id, label: e.target.value })} />
                <Button variant="secondary" icon={Check} aria-label={t('set.evt.save')} disabled={!edit.label.trim()} loading={rename.isPending} onClick={() => rename.mutate()} />
                <Button variant="ghost" icon={X} aria-label={t('set.evt.cancel')} onClick={() => setEdit(null)} />
              </>
            ) : (
              <>
                <span className="evtypes__name">{x.label}</span>
                <span className="muted small">{t('set.evt.counts', { rules: x.ruleCount, events: x.eventCount })}</span>
                <Button variant="ghost" icon={Pencil} aria-label={t('set.evt.rename')} onClick={() => { setErr(null); setEdit({ id: x.id, label: x.label }); }} />
                <Button variant="ghost" icon={Trash2} aria-label={t('set.evt.remove')} title={used(x) ? t('set.evt.inUseHint') : undefined}
                  disabled={used(x)} loading={remove.isPending && remove.variables === x.id} onClick={() => remove.mutate(x.id)} />
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
