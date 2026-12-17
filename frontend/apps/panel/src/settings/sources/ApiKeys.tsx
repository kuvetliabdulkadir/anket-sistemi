import { DateInput, panelToday } from '../../components/DateInput';
// "Dış sistem anahtarları": ÇİP vb. için API anahtarı üretir, listeler, iptal eder (göç 066).
// Anahtar yalnız oluşturulduğunda bir kez gösterilir; sonra yalnız ilk 8 karakteri görünür.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban } from 'lucide-react';
import { apiKeysApi, type ApiKeyScope } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { Note } from '../../components/formBits';

const KEY = ['settings', 'api-keys'] as const;
const SCOPES: ApiKeyScope[] = ['events:write', 'units:write', 'actions:read', 'actions:write'];

export function ApiKeys() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: apiKeysApi.list });
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiKeyScope[]>(['events:write']);
  const [invalidDate, setInvalidDate] = useState(false);
  const [expires, setExpires] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const create = useMutation({
    mutationFn: () => apiKeysApi.create({ name: name.trim(), scopes, expiresAt: expires ? new Date(`${expires}T23:59:59+03:00`).toISOString() : null }),
    onSuccess: (r) => { setErr(null); setFresh(r.key); setCopied(false); setName(''); setExpires(''); qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => setErr(t((e as { status?: number }).status === 422 ? 'set.apk.bad' : 'set.err.save')),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => apiKeysApi.revoke(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: () => setErr(t('set.err.save')),
  });
  const toggle = (s: ApiKeyScope) => setScopes((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]));
  const items = q.data?.items ?? [];

  return (
    <div className="pform">
      {err && <Note tone="error">{err}</Note>}
      {fresh && (
        <>
          <Note tone="warn">{t('set.apk.newTitle')}. {t('set.apk.newHint')}</Note>
          <code className="apikey">{fresh}</code>
          <div>
            <Button variant="secondary" onClick={() => { void navigator.clipboard.writeText(fresh); setCopied(true); }}>{copied ? t('set.apk.copied') : t('set.apk.copy')}</Button>
            <Button variant="ghost" onClick={() => setFresh(null)}>{t('set.apk.close')}</Button>
          </div>
        </>
      )}
      {!items.length && !q.isLoading && <p className="muted small">{t('set.apk.empty')}</p>}
      <ul className="setlist api-keys">
        {items.map((k) => (
          <li key={k.id} className={k.revokedAt ? 'setlist__row is-dim' : 'setlist__row'}>
            <div className="setlist__main">
              <div className="apikey-title">
                <strong>{k.name}</strong>
                <code className="muted">{k.prefix}…</code>
              </div>
              <div className="apikey-details muted">
                <div className="api-grants">{k.scopes.map(s => <span key={s}>{t(`set.apk.scope.${s.replace(':', '_')}`)}</span>)}</div>
                <span>{k.revokedAt ? t('set.apk.revoked') : t('set.apk.lastUsed', { when: k.lastUsedAt ? formatDateTime(k.lastUsedAt) : t('set.apk.never') })}</span>
              </div>
            </div>
            {!k.revokedAt && <Button variant="ghost" icon={Ban} aria-label={t('set.apk.revoke')} title={t('set.apk.revoke')} loading={revoke.isPending && revoke.variables === k.id} onClick={() => revoke.mutate(k.id)} />}
          </li>
        ))}
      </ul>
      <Field label={t('set.apk.name')} htmlFor="apk-name">
        <input id="apk-name" className="ui-input" maxLength={80} placeholder={t('set.apk.namePh')} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <fieldset className="ev-options api-scopes">
        <legend className="small">{t('set.apk.scopes')}</legend>
        <div className="api-scope-list">
          {SCOPES.map(s => (
            <label key={s} className="ev-option">
              <input type="checkbox" checked={scopes.includes(s)} onChange={() => toggle(s)} />
              <span>{t(`set.apk.scope.${s.replace(':', '_')}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field label={t('set.apk.expires')} htmlFor="apk-exp">
        <DateInput id="apk-exp" min={panelToday()} onInvalidChange={setInvalidDate} value={expires} onChange={(e) => setExpires(e.target.value)} />
      </Field>
      <Button disabled={invalidDate || !name.trim() || !scopes.length} loading={create.isPending} onClick={() => create.mutate()}>{t('set.apk.create')}</Button>
    </div>
  );
}
