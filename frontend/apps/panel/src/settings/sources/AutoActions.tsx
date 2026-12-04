// "Otomatik aksiyon": tek anahtar + iki sayı. Açıkken sistem kural beklemeden aksiyon açar (göç 067).
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { autoActionsApi, type AutoActionSettings } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { Note } from '../../components/formBits';

const KEY = ['settings', 'auto-actions'] as const;

export function AutoActions() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: autoActionsApi.get });
  const [v, setV] = useState<AutoActionSettings | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  useEffect(() => { if (q.data) setV(q.data); }, [q.data]);

  const save = useMutation({
    mutationFn: () => autoActionsApi.save(v!),
    onSuccess: (r) => { setV(r); setMsg({ tone: 'info', text: t('set.aut.saved') }); qc.setQueryData(KEY, r); },
    onError: () => setMsg({ tone: 'error', text: t('set.err.save') }),
  });
  if (!v) return null;
  const num = (k: 'threshold' | 'minN', raw: string) => setV({ ...v, [k]: Number(raw) });

  return (
    <div className="pform">
      {msg && <Note tone={msg.tone}>{msg.text}</Note>}
      <label className="check">
        <input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} /> {t('set.aut.enabled')}
      </label>
      <p className="muted small">{t('set.aut.how')}</p>
      <Field label={t('set.aut.threshold')} hint={t('set.aut.thresholdHint')} htmlFor="aut-th">
        <input id="aut-th" className="ui-input" type="number" min={0} max={10} step={0.5} value={v.threshold} onChange={(e) => num('threshold', e.target.value)} />
      </Field>
      <Field label={t('set.aut.minN')} hint={t('set.aut.minNHint')} htmlFor="aut-n">
        <input id="aut-n" className="ui-input" type="number" min={5} max={10000} step={1} value={v.minN} onChange={(e) => num('minN', e.target.value)} />
      </Field>
      <Button loading={save.isPending} onClick={() => { setMsg(null); save.mutate(); }}>{t('set.aut.save')}</Button>
      <p className="muted small">{t('set.aut.manual')}</p>
    </div>
  );
}
