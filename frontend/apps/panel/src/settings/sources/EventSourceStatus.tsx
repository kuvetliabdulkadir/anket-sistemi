// Olay kaynağı durumu: olay gönderen anahtarlar, son 24 saat / 7 gün sayaçları, imza anahtarı ve son istekler.
// "Hatalı istek" / "Atlanan satır" kartından o dönemin o türden istekleri listelenir (en çok 500).
// İmza anahtarı yalnız oluşturulduğu anda bir kez gösterilir (ApiKeys ile aynı kalıp). 30 sn'de bir yenilenir.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound } from 'lucide-react';
import { eventSourceApi, type EventRequestRow, type EventRequestStatus, type EventSourceStats } from '@anket/api';
import { formatDate, formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button } from '@anket/ui';
import { Note } from '../../components/formBits';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { SettingsCard } from '../SettingsCard';

const KEY = ['settings', 'event-source'] as const;
const TONE: Record<EventRequestStatus, 'success' | 'warning' | 'error' | 'info'> = {
  ok: 'success', partial: 'warning', rejected: 'error', bad_signature: 'error', needs_confirm: 'info',
  skipped: 'warning', unauthorized: 'error',
};
type Filter = 'failed' | 'skipped';
const nf = new Intl.NumberFormat('tr-TR');

function Stats({ s, filter, onPick }: { s: EventSourceStats; filter: Filter | null; onPick: (f: Filter | null) => void }) {
  const { t } = useTranslation('admin');
  const pick = (f: Filter, n: number) => n > 0 && (
    <button type="button" className="link-btn small" aria-pressed={filter === f} onClick={() => onPick(filter === f ? null : f)}>
      {filter === f ? t('set.src.es.back') : t('set.src.es.show')}
    </button>
  );
  return (
    <div className="pform">
      <dl className="setstat">
        <div><dt>{t('set.src.es.requests')}</dt><dd>{nf.format(s.requests)}</dd></div>
        <div><dt>{t('set.src.es.accepted')}</dt><dd>{nf.format(s.accepted)}</dd></div>
        <div><dt>{t('set.src.es.skipped')}</dt><dd className={s.skipped ? 'is-warn' : undefined}>{nf.format(s.skipped)}</dd>{pick('skipped', s.skipped)}</div>
        <div><dt>{t('set.src.es.failed')}</dt><dd className={s.failed > 0 ? 'is-warn' : undefined}>{nf.format(s.failed)}</dd>{pick('failed', s.failed)}</div>
      </dl>
      <p className="muted small">{t('set.src.es.failedHint')}</p>
    </div>
  );
}

export function EventSourceStatus() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: eventSourceApi.get, refetchInterval: 30000 });
  const [week, setWeek] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ask, setAsk] = useState<'rotate' | 'remove' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter | null>(null);
  const hours = week ? 168 : 24;
  const list = useQuery({
    queryKey: [...KEY, 'requests', filter, hours],
    queryFn: () => eventSourceApi.requests(filter!, hours),
    enabled: !!filter,
  });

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
  const rows: EventRequestRow[] = (filter ? list.data : s?.recent) ?? [];
  const hasLegacyRows = rows.some(r => r.skipped > 0 && !r.skipDetails?.length && !r.error);
  const stats = week ? s?.stats7d : s?.stats24h;
  const reasons = Object.entries(stats?.reasons ?? {}).sort((a, b) => b[1] - a[1]);
  const missing = (stats?.skipped ?? 0) - reasons.reduce((sum, [, count]) => sum + count, 0);
  return (
    <SettingsCard title={t('set.src.es.title')} loading={q.isPending}
      aside={<div className="ev-period">
        {['h24', 'd7'].map((period) => (
          <Button key={period} variant="ghost" size="sm" aria-pressed={week === (period === 'd7')} onClick={() => setWeek(period === 'd7')}>
            {t(`set.src.es.${period}`)}
          </Button>
        ))}
      </div>}>
      {q.isError && <Note tone="error">{t('set.src.es.loadError')}</Note>}
      {s && stats && (
        <div className="pform">
          <p className="muted small">{t('set.src.es.lastEvent')}: {s.lastEventAt ? formatDateTime(s.lastEventAt) : t('set.src.es.noEvent')}</p>
          {!s.keys.length ? <Note tone="warn">{t('set.src.es.noKeys')}</Note>
            : !s.stats24h.requests && <Note tone="info">{t('set.src.es.waiting')}</Note>}
          <Stats s={stats} filter={filter} onPick={setFilter} />
          {stats.skipped > 0 && (
            <div>
              <h3 className="setcard__title">{t('set.src.es.skipReasons')}</h3>
              <ul className="setreasons">
                {reasons.map(([reason, count]) => (
                  <li key={reason}>{t(`set.ev.skip.${reason}`)} · <strong>{nf.format(count)}</strong></li>
                ))}
                {missing > 0 && <li>{t('set.src.es.unrecorded')} · {nf.format(missing)}</li>}
              </ul>
            </div>
          )}
          <h3 className="setcard__title">
            {filter ? t(filter === 'failed' ? 'set.src.es.listFailed' : 'set.src.es.listSkipped') : t('set.src.es.recent')} ({rows.length})
          </h3>
          {filter && <p><Button variant="ghost" size="sm" onClick={() => setFilter(null)}>{t('set.src.es.back')}</Button></p>}
          {filter && list.isError && <Note tone="error">{t('set.src.es.loadError')}</Note>}
          {filter && list.isPending ? <p className="muted small">…</p>
          : !rows.length ? <p className="muted small">{filter ? t('set.src.es.listEmpty') : t('set.src.es.recentEmpty')}</p> : (
            <div className="ev-requests table-wrap">
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th>{t('set.src.es.at')}</th><th>{t('set.src.es.key')} / {t('set.src.es.type')}</th>
                    <th className="num">{t('set.src.es.rows')}</th><th className="num">{t('set.src.es.ok')}</th><th className="num">{t('set.src.es.skip')}</th><th>{t('set.src.es.state')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td><time dateTime={r.at}>
                        {formatDate(r.at, { day: 'numeric', month: 'short', year: 'numeric' })}
                        <span>{formatDate(r.at, { hour: '2-digit', minute: '2-digit' })}</span>
                      </time></td>
                      <td>{r.keyName ?? '—'}{r.eventType && <span className="ev-type">{r.eventType}</span>}</td>
                      <td className="num" data-label={t('set.src.es.rows')}>{r.rows}</td>
                      <td className="num" data-label={t('set.src.es.ok')}>{r.accepted}</td>
                      <td className="num" data-label={t('set.src.es.skip')}>{r.skipped}</td>
                      <td><div className="ev-result">
                        <span title={r.status === 'partial' ? t('set.src.es.partialTip', { accepted: r.accepted, skipped: r.skipped }) : undefined}>
                          <Badge tone={TONE[r.status]}>{t(`set.src.es.st.${r.status}`)}</Badge>
                        </span>
                        {!!r.skipDetails?.length && (
                          <div className="ev-skip-list">
                            {r.skipDetails.map(({ row, reason }) => (
                              <div key={row} className="table__sub">
                                {t('set.src.es.rowReason', { row, reason: t(`set.ev.skip.${reason}`) })}
                              </div>
                            ))}
                          </div>
                        )}
                        {r.error && <div className="table__sub">{r.error}</div>}
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {hasLegacyRows && <p className="ev-legacy">{t('set.src.es.legacy')}</p>}
              {filter && rows.length >= 500 && <p className="muted small">{t('set.src.es.listCap')}</p>}
            </div>
          )}
            {err && <Note tone="error">{err}</Note>}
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
