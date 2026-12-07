// "Olay alanları": olaya eklenebilen serbest alanların kayıt defteri (ad, tür, seçenekler).
// Alan silinse de eski olaylardaki değerler durur. Excel yüklemesinde bu alanlar ek sütun olarak eşlenir.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { ApiError, eventFieldsApi, type EventField, type EventFieldKind } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Switch } from '@anket/ui';
import { PLACEHOLDERS_KEY } from '../../lib/placeholders';
import { Select } from '../../components/Select';
import { Note } from '../../components/formBits';

const KEY = ['settings', 'event-fields'] as const;
const KINDS: EventFieldKind[] = ['text', 'number', 'date', 'choice'];
/** Seçenekler tek metin kutusunda virgül ya da satırla ayrılır */
const parseChoices = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

export function EventFields() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: eventFieldsApi.list });
  const [draft, setDraft] = useState<{ label: string; kind: EventFieldKind; choices: string }>({ label: '', kind: 'text', choices: '' });
  const [edit, setEdit] = useState<{ id: string; label: string; choices: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const done = () => { setErr(null); qc.invalidateQueries({ queryKey: KEY }); qc.invalidateQueries({ queryKey: PLACEHOLDERS_KEY }); };
  const fail = (e: unknown) => {
    const f = e instanceof ApiError ? e.fields : undefined;
    setErr(t(e instanceof ApiError && e.status === 409 ? 'set.fld.nameTaken' : f?.fields === 'limit' ? 'set.fld.limit' : f?.choices ? 'set.fld.choicesBad' : 'set.err.save'));
  };

  const create = useMutation({
    mutationFn: () => eventFieldsApi.create({ label: draft.label.trim(), kind: draft.kind, ...(draft.kind === 'choice' ? { choices: parseChoices(draft.choices) } : {}) }),
    onSuccess: () => { setDraft({ label: '', kind: 'text', choices: '' }); done(); },
    onError: fail,
  });
  const save = useMutation({
    mutationFn: (f: EventField) => eventFieldsApi.update(f.id, { label: edit!.label.trim(), ...(f.kind === 'choice' ? { choices: parseChoices(edit!.choices) } : {}) }),
    onSuccess: () => { setEdit(null); done(); },
    onError: fail,
  });
  // Mesajda kullan anahtarı anında kaydedilir
  const inMsg = useMutation({ mutationFn: (f: EventField) => eventFieldsApi.update(f.id, { inMessages: !f.inMessages }), onSuccess: done, onError: fail });
  const remove = useMutation({ mutationFn: (id: string) => eventFieldsApi.remove(id), onSuccess: done, onError: fail });

  if (q.isLoading) return null;
  const list = q.data ?? [];
  const choiceOk = draft.kind !== 'choice' || parseChoices(draft.choices).length >= 2;

  return (
    <div className="pform">
      {err && <Note tone="error">{err}</Note>}
      {!list.length && <p className="muted small">{t('set.fld.empty')}</p>}
      {list.length > 0 && <p className="muted small">{t('set.fld.inMessagesHint')}</p>}
      <ul className="evtypes">
        {list.map((x) => (
          <li key={x.id} className="evtypes__row">
            {edit?.id === x.id ? (
              <>
                <input className="ui-input" aria-label={t('set.fld.name')} value={edit.label} maxLength={60} onChange={(e) => setEdit({ ...edit, label: e.target.value })} />
                {x.kind === 'choice' && <input className="ui-input" aria-label={t('set.fld.choices')} value={edit.choices} onChange={(e) => setEdit({ ...edit, choices: e.target.value })} />}
                <Button variant="secondary" icon={Check} aria-label={t('set.fld.save')} disabled={!edit.label.trim() || (x.kind === 'choice' && parseChoices(edit.choices).length < 2)} loading={save.isPending} onClick={() => save.mutate(x)} />
                <Button variant="ghost" icon={X} aria-label={t('set.fld.cancel')} onClick={() => setEdit(null)} />
              </>
            ) : (
              <>
                <span className="evtypes__name">{x.label}</span>
                <span className="muted small">{t(`set.fld.kind.${x.kind}`)}{x.kind === 'choice' ? ` · ${x.choices.join(', ')}` : ''} · {t('set.fld.count', { count: x.eventCount })}</span>
                <Switch checked={x.inMessages} disabled={inMsg.isPending} onChange={() => inMsg.mutate(x)} label={t('set.fld.inMessages')} />
                <Button variant="ghost" icon={Pencil} aria-label={t('set.fld.rename')} onClick={() => { setErr(null); setEdit({ id: x.id, label: x.label, choices: x.choices.join(', ') }); }} />
                <Button variant="ghost" icon={Trash2} aria-label={t('set.fld.remove')} loading={remove.isPending && remove.variables === x.id} onClick={() => remove.mutate(x.id)} />
              </>
            )}
          </li>
        ))}
      </ul>
      <fieldset className="pform__groups">
        <legend>{t('set.fld.add')}</legend>
        <Field label={t('set.fld.name')} htmlFor="fld-name">
          <input id="fld-name" className="ui-input" value={draft.label} maxLength={60} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
        </Field>
        <Field label={t('set.fld.kindLabel')} htmlFor="fld-kind">
          <Select id="fld-kind" className="ui-input" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as EventFieldKind })}>
            {KINDS.map((k) => <option key={k} value={k}>{t(`set.fld.kind.${k}`)}</option>)}
          </Select>
        </Field>
        {draft.kind === 'choice' && (
          <Field label={t('set.fld.choices')} hint={t('set.fld.choicesHint')} htmlFor="fld-choices">
            <input id="fld-choices" className="ui-input" value={draft.choices} onChange={(e) => setDraft({ ...draft, choices: e.target.value })} />
          </Field>
        )}
        <div className="setbtns">
          <Button icon={Plus} disabled={!draft.label.trim() || !choiceOk} loading={create.isPending} onClick={() => create.mutate()}>{t('set.fld.addBtn')}</Button>
        </div>
      </fieldset>
    </div>
  );
}
