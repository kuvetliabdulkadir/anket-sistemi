// Tekrarlayan gönderim detayı (Faz 6 / 6.7): takvim, durum (duraklama sebebi), son atlanan dönemin
// sebebi, dönem gönderimleri, duraklat / sürdür / bitir ve bitiş koşulu. Başka ayar değişmez (G11):
// kitle ya da metin değişecekse tanım bitirilip yenisi açılır (dönemler karşılaştırılabilir kalsın).
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, Square } from 'lucide-react';
import { ApiError, recurrencesApi, type RecurrenceDetail } from '@anket/api';
import { formatDate, formatDateTime, useTranslation } from '@anket/i18n';
import { Button, Drawer, ErrorState, Field, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { Select } from '../../components/Select';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { rqk, StatusBadge, useCadence } from './RecurringPage';
import '../../actions/actions.css'; // ortak detay düzeni (actd__*)
import { panelToday, DateInput } from '../../components/DateInput';

export function RecurringDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const q = useQuery({ queryKey: rqk.detail(id ?? ''), queryFn: () => recurrencesApi.get(id!), enabled: !!id });
  const notFound = q.error instanceof ApiError && q.error.status === 404;
  return (
    <Drawer open={!!id} width={600} title={q.data?.name ?? t('rec.detailTitle')} onClose={onClose} closeLabel={t('actions.close', { ns: 'common' })}
      footer={<><span className="spacer" /><Button variant="ghost" onClick={onClose}>{t('actions.close', { ns: 'common' })}</Button></>}>
      {q.isLoading ? (
        <Skeleton height={300} />
      ) : notFound ? (
        <ErrorState title={t('rec.notFound')} />
      ) : q.isError || !q.data ? (
        <ErrorState title={t('rec.loadError')} action={<Button variant="secondary" onClick={() => q.refetch()}>{t('actions.retry', { ns: 'common' })}</Button>} />
      ) : (
        <Detay r={q.data} />
      )}
    </Drawer>
  );
}

/** Son atlanan dönemin sebebi: "AUDIENCE_BELOW_THRESHOLD", "VALIDATION:whatsapp_disabled", "missed" … */
function useSkipText() {
  const { t } = useTranslation('panel');
  return (kod: string) => {
    const [ana] = kod.split(':');
    return t(`rec.skip.${ana}`, { defaultValue: t('rec.skip.other', { code: kod }) });
  };
}

function Detay({ r }: { r: RecurrenceDetail }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const cadence = useCadence();
  const skip = useSkipText();
  const [busy, setBusy] = useState<string | null>(null);
  const [bitir, setBitir] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [end, setEnd] = useState<'none' | 'date' | 'count'>('none');
  const [endsOn, setEndsOn] = useState('');
  const [maxRuns, setMaxRuns] = useState(4);
  useEffect(() => {
    setEnd(r.endsOn ? 'date' : r.maxRuns ? 'count' : 'none');
    setEndsOn(r.endsOn ?? '');
    setMaxRuns(r.maxRuns ?? Math.max(r.runsDone + 1, 4));
  }, [r.id, r.endsOn, r.maxRuns]);

  async function calis(k: string, fn: () => Promise<RecurrenceDetail>, ok: string) {
    setBusy(k);
    setHata(null);
    try {
      const yeni = await fn();
      qc.setQueryData(rqk.detail(r.id), yeni);
      await qc.invalidateQueries({ queryKey: rqk.all, exact: true });
      toast(ok);
      return true;
    } catch (e) {
      const f = e instanceof ApiError ? e.fields : undefined;
      setHata(f ? t(`rec.err.${Object.values(f)[0]}`, { defaultValue: t('rec.err.save') }) : t('rec.err.save'));
      return false;
    } finally {
      setBusy(null);
    }
  }

  const bitisDegisti =
    (end === 'date' ? endsOn : null) !== r.endsOn || (end === 'count' ? maxRuns : null) !== r.maxRuns;

  return (
    <div className="actd">
      <div className="actd__badges"><StatusBadge r={r} /></div>
      <dl className="actd__facts">
        <div><dt>{t('rec.col.survey')}</dt><dd><Link to={`/raporlar/${r.survey.id}`}>{r.survey.title}</Link></dd></div>
        <div><dt>{t('rec.col.cadence')}</dt><dd>{cadence(r)} · {r.sendTime}</dd></div>
        <div><dt>{t('rec.openDays')}</dt><dd>{t('rec.days', { count: r.openDays })}</dd></div>
        <div><dt>{t('rec.col.next')}</dt><dd>{r.nextRunAt ? formatDateTime(r.nextRunAt) : '—'}</dd></div>
        <div><dt>{t('rec.col.periods')}</dt><dd>{r.maxRuns ? `${r.runsDone} / ${r.maxRuns}` : r.runsDone}</dd></div>
        <div><dt>{t('rec.owner')}</dt><dd>{r.owner} · {formatDate(r.createdAt)}</dd></div>
      </dl>

      {r.status === 'paused' && r.pauseReason !== 'manual' && <Note tone="warn">{t(`rec.pausedNote.${r.pauseReason}`)}</Note>}
      {r.lastError && <Note tone="info">{t('rec.lastSkippedNote', { reason: skip(r.lastError) })}</Note>}

      {r.status !== 'ended' && (
        <div className="actd__acts">
          {r.status === 'active' && (
            <Button size="sm" variant="secondary" icon={Pause} loading={busy === 'pause'} disabled={!!busy}
              onClick={() => calis('pause', () => recurrencesApi.pause(r.id), t('rec.toast.paused'))}>{t('rec.pause')}</Button>
          )}
          {r.status === 'paused' && (
            <Button size="sm" variant="secondary" icon={Play} loading={busy === 'resume'} disabled={!!busy}
              onClick={() => calis('resume', () => recurrencesApi.resume(r.id), t('rec.toast.resumed'))}>{t('rec.resume')}</Button>
          )}
          <Button size="sm" variant="ghost" icon={Square} disabled={!!busy} onClick={() => setBitir(true)}>{t('rec.end')}</Button>
        </div>
      )}

      {r.status !== 'ended' && (
        <section aria-label={t('rec.endTitle')}>
          <h3 className="actd__h">{t('rec.endTitle')}</h3>
          <div className="pform__row">
            <Field label={t('wizard.sch.repeatEnd')} htmlFor="rc-end">
              <Select id="rc-end" className="ui-input" value={end} onChange={(e) => setEnd(e.target.value as typeof end)}>
                <option value="none">{t('wizard.sch.repeatEndNone')}</option>
                <option value="date">{t('wizard.sch.repeatEndDate')}</option>
                <option value="count">{t('wizard.sch.repeatEndCount')}</option>
              </Select>
            </Field>
            {end === 'date' && (
              <Field label={t('wizard.sch.endsOn')} htmlFor="rc-endson">
                <DateInput id="rc-endson" min={panelToday()} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
              </Field>
            )}
            {end === 'count' && (
              <Field label={t('wizard.sch.maxRuns')} htmlFor="rc-max">
                <input id="rc-max" type="number" min={2} max={120} className="ui-input ui-input--short" value={maxRuns} onChange={(e) => setMaxRuns(Number(e.target.value))} />
              </Field>
            )}
          </div>
          <Button size="sm" variant="secondary" disabled={!bitisDegisti || !!busy || (end === 'date' && !endsOn)} loading={busy === 'end-set'}
            onClick={() => calis('end-set', () => recurrencesApi.setEnd(r.id, { endsOn: end === 'date' ? endsOn : null, maxRuns: end === 'count' ? maxRuns : null }), t('rec.toast.saved'))}>
            {t('actions.save', { ns: 'common' })}
          </Button>
          <p className="muted small">{t('rec.onlyEnd')}</p>
        </section>
      )}
      {hata && <Note tone="error">{hata}</Note>}

      <section aria-label={t('rec.periodsTitle')}>
        <h3 className="actd__h">{t('rec.periodsTitle')}</h3>
        {r.waves.length === 0 ? (
          <p className="muted small">{t('rec.noPeriods')}</p>
        ) : (
          <ul className="recwaves">
            {r.waves.map((w) => (
              <li key={w.id}>
                <Link to={`/gonderimler/${w.id}`}>{t('rec.period', { no: w.periodNo })}</Link>
                <span className="muted small">
                  {' '}
                  {w.startAt ? formatDate(w.startAt) : '—'} · {t(`waves.status.${w.status}`)} · {t('rec.recipients', { count: w.recipients })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog open={bitir} title={t('rec.endConfirmTitle')} text={t('rec.endConfirmText')} okLabel={t('rec.end')} danger busy={busy === 'end'}
        onClose={() => setBitir(false)}
        onOk={async () => { if (await calis('end', () => recurrencesApi.end(r.id), t('rec.toast.ended'))) setBitir(false); }} />
    </div>
  );
}
