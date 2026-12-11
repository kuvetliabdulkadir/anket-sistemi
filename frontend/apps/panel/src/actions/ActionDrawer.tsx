// Aksiyon detayı (Faz 6): bilgiler, önce / sonra puanı, durum düğmeleri, gelişme kaydı ve not.
// Hangi düğmenin açık olduğu sunucunun `can` alanından (yönetici / sorumlu / takipçi); asıl denetim sunucuda.
// İptal sebep ister (ayrı pencere). Düzenle → ActionForm.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Pause, Pencil, Play, RotateCcw } from 'lucide-react';
import { ApiError, actionsApi, type ActionDetail, type ActionState, type ActionUpdate } from '@anket/api';
import { formatDate, formatDateTime, useTranslation } from '@anket/i18n';
import { Button, Drawer, ErrorState, Field, Modal, Skeleton } from '@anket/ui';
import { Note } from '../components/formBits';
import { useToast } from '../toast';
import { ActionForm } from './ActionForm';
import { DueDate, PriorityText, StateBadge, scoreDelta, scoreText } from './cells';
import { aqk, useAction } from './queries';
import { ResponseSummaryCard } from './ResponseSummaryCard';

/** Bulunulan durumdan açılan geçişler (sunucu kuralıyla aynı; iptal ayrı). */
const GECIS: Record<ActionState, { to: ActionState; icon: typeof Play; key: string }[]> = {
  planned: [
    { to: 'in_progress', icon: Play, key: 'start' },
    { to: 'blocked', icon: Pause, key: 'block' },
    { to: 'done', icon: CheckCircle2, key: 'complete' },
  ],
  in_progress: [
    { to: 'blocked', icon: Pause, key: 'block' },
    { to: 'done', icon: CheckCircle2, key: 'complete' },
  ],
  blocked: [
    { to: 'in_progress', icon: Play, key: 'resume' },
    { to: 'done', icon: CheckCircle2, key: 'complete' },
  ],
  done: [{ to: 'in_progress', icon: RotateCcw, key: 'reopen' }],
  cancelled: [],
};

export function ActionDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const q = useAction(id);
  const a = q.data;
  const [edit, setEdit] = useState(false);
  const notFound = q.error instanceof ApiError && q.error.status === 404;

  return (
    <>
      <Drawer
        open={!!id}
        width={600}
        title={a?.title ?? t('act.detailTitle')}
        onClose={onClose}
        closeLabel={t('actions.close', { ns: 'common' })}
        footer={
          <>
            <span className="spacer" />
            {a?.can.edit && <Button variant="secondary" icon={Pencil} onClick={() => setEdit(true)}>{t('act.edit')}</Button>}
            <Button variant="ghost" onClick={onClose}>{t('actions.close', { ns: 'common' })}</Button>
          </>
        }
      >
        {q.isLoading ? (
          <Skeleton height={320} />
        ) : notFound ? (
          <ErrorState title={t('act.notFound')} />
        ) : q.isError || !a ? (
          <ErrorState title={t('act.loadError')} action={<Button variant="secondary" onClick={() => q.refetch()}>{t('actions.retry', { ns: 'common' })}</Button>} />
        ) : (
          <Detay a={a} />
        )}
      </Drawer>
      {a && <ActionForm open={edit} action={a} onClose={() => setEdit(false)} />}
    </>
  );
}

function Detay({ a }: { a: ActionDetail }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [iptal, setIptal] = useState(false);
  const [sebep, setSebep] = useState('');
  const [not, setNot] = useState('');
  const [hata, setHata] = useState<string | null>(null);

  async function calis(anahtar: string, fn: () => Promise<ActionDetail>, ok?: string) {
    setBusy(anahtar);
    setHata(null);
    try {
      const r = await fn();
      qc.setQueryData(aqk.detail(a.id), r);
      await qc.invalidateQueries({ queryKey: ['actions', 'list'] });
      await qc.invalidateQueries({ queryKey: aqk.badge });
      if (ok) toast(ok);
      return true;
    } catch (e) {
      setHata(e instanceof ApiError && e.status === 403 ? t('act.err.forbidden') : t('act.err.save'));
      return false;
    } finally {
      setBusy(null);
    }
  }

  const delta = scoreDelta(a.baseline, a.outcome);

  return (
    <div className="actd">
      <div className="actd__badges">
        <StateBadge state={a.state} />
        <PriorityText p={a.priority} />
        {a.overdue && <span className="actdue is-late">{t('act.overdue')}</span>}
      </div>

      <dl className="actd__facts">
        <div><dt>{t('act.col.owner')}</dt><dd>{a.owner.name}</dd></div>
        <div><dt>{t('act.col.unit')}</dt><dd>{a.unit?.name ?? t('act.companyWide')}</dd></div>
        <div><dt>{t('act.col.due')}</dt><dd><DueDate dueOn={a.dueOn} overdue={a.overdue} /></dd></div>
        {a.survey && (
          <div>
            <dt>{t('act.f.survey')}</dt>
            <dd>
              {a.canViewReport !== false ? (
                <Link to={`/raporlar/${a.survey.id}`}>{a.survey.title}</Link>
              ) : (
                <span>{a.survey.title}</span>
              )}
              {a.wave ? ` · ${a.wave.name}` : ''}
            </dd>
          </div>
        )}
        {a.questionText && (
          <div>
            <dt>İlgili soru</dt>
            <dd>{a.questionText}</dd>
          </div>
        )}
        {a.followers.length > 0 && <div><dt>{t('act.f.followers')}</dt><dd>{a.followers.map((f) => f.name).join(', ')}</dd></div>}
        <div><dt>{t('act.f.created')}</dt><dd>{a.createdBy} · {formatDate(a.createdAt)}</dd></div>
        {a.doneAt && <div><dt>{t('act.f.doneAt')}</dt><dd>{formatDate(a.doneAt)}</dd></div>}
      </dl>

      {a.state === 'cancelled' && a.cancelReason && <Note tone="warn">{t('act.cancelledNote', { reason: a.cancelReason })}</Note>}
      {a.responseSummary && <ResponseSummaryCard s={a.responseSummary} />}
      {a.description && <p className="actd__desc">{a.description}</p>}

      {/* Önce / sonra puanı (rapordaki karşılaştırma hesabı; eşik altı → boş) */}
      {(a.survey && a.questionLineageId) && (
        <section className="actd__scores" aria-label={t('act.scores')}>
          <div className="actscore">
            <span className="muted small">{t('act.baseline')}</span>
            <strong className="table__num">{a.baseline ? scoreText(a.baseline) : '—'}</strong>
          </div>
          <div className="actscore">
            <span className="muted small">{a.outcomeFinal ? t('act.outcome') : t('act.outcomeLive')}</span>
            <strong className="table__num">{a.outcome ? scoreText(a.outcome) : '—'}</strong>
          </div>
          {delta && <div className="actscore"><span className="muted small">{t('act.delta')}</span><strong className="table__num">{delta}</strong></div>}
          {!a.baseline && <p className="muted small actd__scorenote">{t('act.noScore')}</p>}
          {!a.followUpWave && <p className="muted small actd__scorenote">{t('act.noFollowUp')}</p>}
        </section>
      )}

      {a.can.changeState && (
        <div className="actd__acts">
          {GECIS[a.state].map((g) => (
            <Button key={g.to} variant={g.to === 'done' ? 'primary' : 'secondary'} size="sm" icon={g.icon}
              loading={busy === g.to} disabled={!!busy}
              onClick={() => calis(g.to, () => actionsApi.setState(a.id, g.to), t('act.toast.state', { state: t(`act.state.${g.to}`) }))}>
              {t(`act.do.${g.key}`)}
            </Button>
          ))}
          {a.can.cancel && (
            <Button variant="ghost" size="sm" icon={Ban} disabled={!!busy} onClick={() => { setSebep(''); setIptal(true); }}>{t('act.do.cancel')}</Button>
          )}
        </div>
      )}
      {hata && <Note tone="error">{hata}</Note>}

      <section className="actd__log" aria-label={t('act.log')}>
        <h3 className="actd__h">{t('act.log')}</h3>
        {a.can.comment && (
          <div className="actd__note">
            <Field label={t('act.addNote')} htmlFor="ac-note" hint={t('act.f.descriptionHint')}>
              <textarea id="ac-note" className="ui-input" rows={2} maxLength={4000} value={not} onChange={(e) => setNot(e.target.value)} />
            </Field>
            <Button size="sm" variant="secondary" disabled={!not.trim() || !!busy} loading={busy === 'note'}
              onClick={async () => { if (await calis('note', () => actionsApi.addNote(a.id, not.trim()))) setNot(''); }}>
              {t('act.saveNote')}
            </Button>
          </div>
        )}
        {a.updates.length === 0 ? (
          <p className="muted small">{t('act.logEmpty')}</p>
        ) : (
          <ol className="actlog">
            {a.updates.map((u) => <Kayit key={u.id} u={u} />)}
          </ol>
        )}
      </section>

      <Modal open={iptal} title={t('act.cancelTitle')} onClose={() => setIptal(false)} closeLabel={t('actions.close', { ns: 'common' })}
        footer={<>
          <span className="spacer" />
          <Button variant="ghost" onClick={() => setIptal(false)}>{t('actions.cancel', { ns: 'common' })}</Button>
          <Button variant="danger" disabled={!sebep.trim()} loading={busy === 'cancelled'}
            onClick={async () => { if (await calis('cancelled', () => actionsApi.setState(a.id, 'cancelled', sebep.trim()), t('act.toast.cancelled'))) setIptal(false); }}>
            {t('act.do.cancel')}
          </Button>
        </>}>
        <p className="muted">{t('act.cancelText')}</p>
        <Field label={t('act.cancelReason')} htmlFor="ac-why">
          <textarea id="ac-why" className="ui-input" rows={3} maxLength={4000} value={sebep} onChange={(e) => setSebep(e.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}

/** Gelişme kaydı satırı: not ve / veya alan değişiklikleri ("Durum: Planlandı → Sürüyor"). */
function Kayit({ u }: { u: ActionUpdate }) {
  const { t } = useTranslation('panel');
  const deger = (k: string, v: unknown): string => {
    if (v === null || v === undefined || v === '') return '—';
    if (k === 'state') return t(`act.state.${String(v)}`);
    if (k === 'priority') return t(`act.priority.${String(v)}`);
    if (k === 'dueOn') return formatDate(String(v), { day: 'numeric', month: 'short', year: 'numeric' });
    if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
    return String(v);
  };
  return (
    <li className="actlog__item">
      <div className="actlog__head">
        <strong>{u.author}</strong>
        <span className="muted small">{formatDateTime(u.at)}</span>
      </div>
      {u.changes && (
        <ul className="actlog__changes">
          {Object.entries(u.changes).map(([k, [once, sonra]]) => (
            <li key={k}>
              {k === 'description'
                ? t('act.change.descriptionChanged')
                : `${t(`act.change.${k}`, { defaultValue: k })}: ${deger(k, once)} → ${deger(k, sonra)}`}
            </li>
          ))}
        </ul>
      )}
      {u.note && <p className="actlog__note">{u.note}</p>}
    </li>
  );
}
