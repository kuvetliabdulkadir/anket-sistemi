// Olay kaynağı durumu: olay gönderen anahtarlar, son 24 saat / 7 gün sayaçları, imza anahtarı ve son istekler.
// İmza anahtarı yalnız oluşturulduğu anda bir kez gösterilir (ApiKeys ile aynı kalıp). 30 sn'de bir yenilenir.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound } from 'lucide-react';
import { eventSourceApi, type EventRequestStatus, type EventSourceStats } from '@anket/api';
import { formatDateTime, formatRelative, useTranslation } from '@anket/i18n';
import { Badge, Button } from '@anket/ui';
import { Note } from '../../components/formBits';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { SettingsCard } from '../SettingsCard';

const KEY = ['settings', 'event-source'] as const;
const TONE: Record<EventRequestStatus, 'success' | 'warning' | 'error' | 'info'> = {
  ok: 'success', partial: 'warning', rejected: 'error', bad_signature: 'error', needs_confirm: 'info',
};
const nf = new Intl.NumberFormat('tr-TR');

function Stats({ title, s }: { title: string; s: EventSourceStats }) {
  const { t } = useTranslation('admin');
  return (
    <div className="pform">
      <h3 className="setcard__title">{title}</h3>
      <dl className="setstat">
        <div><dt>{t('set.src.es.requests')}</dt><dd>{nf.format(s.requests)}</dd></div>
        <div><dt>{t('set.src.es.accepted')}</dt><dd>{nf.format(s.accepted)}</dd></div>
        <div><dt>{t('set.src.es.skipped')}</dt><dd>{nf.format(s.skipped)}</dd></div>
        <div><dt>{t('set.src.es.failed')}</dt><dd className={s.failed > 0 ? 'is-warn' : undefined}>{nf.format(s.failed)}</dd></div>
      </dl>
    </div>
  );
}

export function EventSourceStatus() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: eventSourceApi.get, refetchInterval: 30000 });
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ask, setAsk] = useState<'rotate' | 'remove' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: eventSourceApi.createSignature,
    onSuccess: (r) => { setErr(null); setAsk(null); setFresh(r.secret); setCopied(false); qc.invalidateQueries({ queryKey: KEY }); },
    onError: () => { setAsk(null); setErr(t('set.src.es.err')); },
  });
  const remove = useMutation({
    mutationFn: eventSourceApi.removeSignature,
    onSuccess: () => { setErr(null); setAsk(null); setFresh(null); qc.invalidateQueries({ queryKey: KEY }); },
    onError: () => { setAsk(null); setErr(t('set.src.es.err')); },
  });

  const s = q.data;
  return (
    <SettingsCard title={t('set.src.es.title')} desc={t('set.src.es.desc')} loading={!s}>
      {s && (
        <div className="pform">
          {err && <Note tone="error">{err}</Note>}
          {!s.keys.length && <Note tone="warn">{t('set.src.es.noKeys')}</Note>}
          {s.keys.length > 0 && (
            <>
              <p className="muted small">{t('set.src.es.keys')}</p>
              <ul className="evtypes">
                {s.keys.map((k) => (
                  <li key={k.id} className="evtypes__row">
                    <span className="evtypes__name">{k.name} <code>{k.prefix}…</code></span>
                    <span className="muted small">{k.lastUsedAt ? t('set.src.es.keyUsed', { when: formatRelative(k.lastUsedAt) }) : t('set.src.es.keyNever')}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="muted small">{t('set.src.es.lastEvent')}: {s.lastEventAt ? formatDateTime(s.lastEventAt) : t('set.src.es.noEvent')}</p>

          <Stats title={t('set.src.es.h24')} s={s.stats24h} />
          <Stats title={t('set.src.es.d7')} s={s.stats7d} />

          <fieldset className="pform__groups">
            <legend>{t('set.src.es.sigTitle')}</legend>
            <p className="muted small">{t('set.src.es.sigDesc')}</p>
            <p>{s.signatureSet ? <Badge tone="success">{t('set.src.es.sigOn', { last4: s.signatureLast4 ?? '' })}</Badge> : <Badge>{t('set.src.es.sigOff')}</Badge>}</p>
            {fresh && (
              <>
                <Note tone="warn">{t('set.src.es.sigNewTitle')}. {t('set.src.es.sigNewHint')}</Note>
                <code className="apikey">{fresh}</code>
                <div className="setbtns">
                  <Button variant="secondary" icon={Copy} onClick={() => { void navigator.clipboard.writeText(fresh); setCopied(true); }}>{copied ? t('set.src.es.copied') : t('set.src.es.copy')}</Button>
                  <Button variant="ghost" onClick={() => setFresh(null)}>{t('set.src.es.close')}</Button>
                </div>
              </>
            )}
            <div className="setbtns">
              <Button variant="secondary" icon={KeyRound} loading={create.isPending} onClick={() => (s.signatureSet ? setAsk('rotate') : create.mutate())}>
                {t(s.signatureSet ? 'set.src.es.sigRotate' : 'set.src.es.sigCreate')}
              </Button>
              {s.signatureSet && <Button variant="ghost" onClick={() => setAsk('remove')}>{t('set.src.es.sigRemove')}</Button>}
            </div>
          </fieldset>

          <h3 className="setcard__title">{t('set.src.es.recent')}</h3>
          {!s.recent.length ? <p className="muted small">{t('set.src.es.recentEmpty')}</p> : (
            <div className="table-wrap">
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th>{t('set.src.es.at')}</th><th>{t('set.src.es.key')}</th><th>{t('set.src.es.type')}</th>
                    <th className="num">{t('set.src.es.rows')}</th><th className="num">{t('set.src.es.ok')}</th><th className="num">{t('set.src.es.skip')}</th><th>{t('set.src.es.state')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.recent.map((r) => (
                    <tr key={r.id}>
                      <td>{formatDateTime(r.at)}</td>
                      <td>{r.keyName ?? '—'}</td>
                      <td>{r.eventType ?? '—'}</td>
                      <td className="num">{r.rows}</td><td className="num">{r.accepted}</td><td className="num">{r.skipped}</td>
                      <td>
                        <Badge tone={TONE[r.status]}>{t(`set.src.es.st.${r.status}`)}</Badge>
                        {r.error && <div className="table__sub">{r.error}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog
        open={ask === 'rotate'} title={t('set.src.es.sigRotateTitle')} text={t('set.src.es.sigRotateText')} okLabel={t('set.src.es.sigRotate')}
        busy={create.isPending} onOk={() => create.mutate()} onClose={() => setAsk(null)}
      />
      <ConfirmDialog
        open={ask === 'remove'} title={t('set.src.es.sigRemoveTitle')} text={t('set.src.es.sigRemoveText')} okLabel={t('set.src.es.sigRemove')} danger
        busy={remove.isPending} onOk={() => remove.mutate()} onClose={() => setAsk(null)}
      />
    </SettingsCard>
  );
}
