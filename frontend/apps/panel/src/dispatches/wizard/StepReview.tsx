// Adım 5 — Özet ve onay: Anket · Kitle · Kanallar · Zaman · Gizlilik · Ulaşılamayacaklar kartları (her birinde "Düzenle").
// Engeller (kırmızı bant) varken başlatma kilitli; anonimde "mod değiştirilemez" onay kutusu zorunlu.
import { useState, type ReactNode } from 'react';
import type { AudiencePreview, WizardMeta } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Note } from '../../components/formBits';
import { usePlaceholders } from '../../lib/placeholders';
import { sampleSms, smsInfo } from '../../lib/sms';
import { blockers, fromLocalInput, repeatOf, type WizardState } from './state';
import { UnreachableModal } from './UnreachableModal';

interface Props {
  s: WizardState;
  meta: WizardMeta;
  preview?: AudiencePreview;
  onEdit: (step: number) => void;
  onChange: (next: WizardState) => void;
}

const nf = new Intl.NumberFormat('tr-TR');

export function StepReview({ s, meta, preview: pv, onEdit, onChange }: Props) {
  const { t } = useTranslation('panel');
  const [listOpen, setListOpen] = useState(false);
  const ph = usePlaceholders();
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  if (!sv) return null;
  const anon = s.privacy === 'anonymous';
  const segs = smsInfo(sampleSms(s.smsText, sv.title, s.endAt, ph.list)).segments;
  const smsPeople = pv ? pv.total - pv.noPhone - pv.noSms : 0;
  const blocks = blockers(s, meta, pv);

  const card = (title: string, step: number, body: ReactNode) => (
    <section className="wz-rcard">
      <header className="wz-rcard__head">
        <h3 className="wz-rcard__title">{title}</h3>
        <button type="button" className="link-btn" onClick={() => onEdit(step)}>{t('wizard.review.edit')}</button>
      </header>
      <div className="wz-rcard__body">{body}</div>
    </section>
  );

  return (
    <section className="st-card" aria-labelledby="wz-h5">
      <h2 id="wz-h5" className="st-card__title">{t('wizard.step.review')}</h2>

      {blocks.map((b) => <Note key={b.key} tone="error">{t(`wizard.block.${b.key}`, b.values ?? {})}</Note>)}

      <div className="wz-rcards">
        {card(t('wizard.review.survey'), 0, <>
          <strong>{sv.title}</strong>
          <span className="muted">{t('surveys.version', { n: sv.version })} · {t('wizard.review.questions', { count: sv.questionCount })}</span>
          <span className="muted">{s.name}</span>
        </>)}
        {card(t('wizard.review.audience'), 1, pv ? <>
          <strong>{t('wizard.aud.people', { count: pv.total })}</strong>
          {pv.sources.map((x, i) => <span key={i} className="muted">{t(`wizard.src.${x.key}`, { name: x.label })}: {nf.format(x.count)}</span>)}
          {pv.excluded > 0 && <span className="muted">{t('wizard.sum.excluded', { count: pv.excluded })}</span>}
        </> : null)}
        {card(t('wizard.review.channels'), 2, <>
          {/* Kanal sırası ve mod (çok kanallı) */}
          <span>{t(s.channels.length > 1 && s.sendMode === 'all' ? 'wizard.review.channelsAll' : 'wizard.review.channelsOrder', { list: s.channels.map((c) => t(`waves.channel.${c}`)).join(' → ') })}</span>
          {s.channels.includes('sms') && <span>{t('wizard.review.sms', { people: nf.format(smsPeople), segs, total: nf.format(smsPeople * segs) })}</span>}
        </>)}
        {card(t('wizard.review.time'), 3, <>
          <span>{s.startMode === 'now' ? t('wizard.review.startNow') : t('wizard.review.startAt', { date: formatDateTime(fromLocalInput(s.startAt)) })}</span>
          <span>{t('wizard.review.endAt', { date: s.endAt ? formatDateTime(fromLocalInput(s.endAt)) : '—' })}</span>
          {repeatOf(s).on && (
            <span>
              {t('wizard.review.repeat', { cadence: t(`rec.cadence.${repeatOf(s).cadence}`, { count: repeatOf(s).everyWeeks }) })}
            </span>
          )}
          {!anon && <span className="muted">{s.reminder.enabled ? t('wizard.review.reminders', { every: s.reminder.everyDays, count: s.reminder.maxCount }) : t('wizard.review.noReminder')}</span>}
        </>)}
        {card(t('wizard.review.privacy'), 3, <>
          <strong>{t(`surveys.filter.${anon ? 'anonymous' : 'named'}`)}</strong>
          {anon && <span className="muted">{t('wizard.sch.threshold', { count: sv.threshold })}</span>}
        </>)}
        {pv && pv.unreachable > 0 && card(t('wizard.review.unreachable'), 1, <>
          <strong>{t('wizard.aud.people', { count: pv.unreachable })}</strong>
          <button type="button" className="link-btn wz-rcard__link" onClick={() => setListOpen(true)}>{t('wizard.sum.seeList')}</button>
        </>)}
      </div>

      {anon && (
        <label className="wz-ack">
          <input type="checkbox" checked={s.ack} onChange={(e) => onChange({ ...s, ack: e.target.checked })} />
          {t('wizard.review.ack')}
        </label>
      )}

      <UnreachableModal open={listOpen} list={pv?.unreachableList ?? []} onClose={() => setListOpen(false)} />
    </section>
  );
}
