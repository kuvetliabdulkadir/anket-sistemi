// Takip listesi (K17-a): YALNIZ anket sonundaki "iletişime geçelim mi?" sorusuna Evet diyen müşteriler.
// "Hayır" diyen veya boş bırakanın cevabı yalnız toplu raporda kalır. Varsayılan süzgeç "Düşük puan".
// Ayrı "Müşteri takibi" yetkisi gerekir; her açılış ve durum değişikliği sunucuda loglanır. Telefon maskeli.
import { Select } from '../../../components/Select';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { automationsApi, type FollowStatus, type FollowUpRow } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button, Skeleton } from '@anket/ui';
import { Note } from '../../../components/formBits';
import { useToast } from '../../../toast';
import { aqk } from '../queries';

const STATUSES: FollowStatus[] = ['new', 'called', 'resolved'];

function Row({ ruleId, r }: { ruleId: string; r: FollowUpRow }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState(r.note);
  const save = useMutation({
    mutationFn: (patch: { status?: FollowStatus; note?: string }) => automationsApi.updateFollowUp(ruleId, r.id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: aqk.follow(ruleId) }),
    onError: () => toast(t('surveys.toast.error')),
  });
  return (
    <li className={'fu-card' + (r.low ? ' is-low' : '')}>
      <div className="fu-card__head">
        <strong>{r.customer}</strong>
        <span className="muted small">{r.phoneMasked} · {r.dealer} · {formatDate(r.txDate)}</span>
        <Select className="ui-input fu-card__status" aria-label={t('auto.fu.status', { name: r.customer })} value={r.status}
          onChange={(e) => save.mutate({ status: e.target.value as FollowStatus })}>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`auto.fu.st.${s}`)}</option>)}
        </Select>
      </div>
      <div className="fu-card__scores">
        {r.scores.map((s) => <span key={s.label} className="fu-score">{s.label}: <strong>{s.value}</strong>/{s.max}</span>)}
      </div>
      {r.comment && <p className="fu-card__comment">{r.comment}</p>}
      <div className="fu-card__note">
        <input className="ui-input" maxLength={500} placeholder={t('auto.fu.notePh')} aria-label={t('auto.fu.note', { name: r.customer })} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button size="sm" variant="secondary" disabled={note === r.note} loading={save.isPending} onClick={() => save.mutate({ note })}>{t('common:actions.save')}</Button>
      </div>
    </li>
  );
}

export function FollowUpTab({ ruleId }: { ruleId: string }) {
  const { t } = useTranslation('panel');
  const [all, setAll] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: aqk.follow(ruleId), queryFn: () => automationsApi.followUps(ruleId) });
  if (isLoading || !data) return <Skeleton height={240} />;
  const rows = data.filter((r) => all || r.low);
  return (
    <div className="fu">
      <Note>{t('auto.fu.info')}</Note>
      <div className="seg" role="group" aria-label={t('auto.fu.filter')}>
        <button type="button" className={'seg__btn' + (!all ? ' is-active' : '')} aria-pressed={!all} onClick={() => setAll(false)}>{t('auto.fu.low')}</button>
        <button type="button" className={'seg__btn' + (all ? ' is-active' : '')} aria-pressed={all} onClick={() => setAll(true)}>{t('auto.fu.all', { count: data.length })}</button>
      </div>
      {rows.length === 0 ? <p className="muted">{t('auto.fu.empty')}</p> : (
        <ul className="fu-list">{rows.map((r) => <Row key={r.id} ruleId={ruleId} r={r} />)}</ul>
      )}
    </div>
  );
}
