// Seçim özeti (yapışkan sağ panel; telefonda altta açılır çekmece): tekil kişi sayısı, kaynağa göre dağılım,
// çift seçilenler, hariçler, telefonu/izni/portal hesabı olmayanlar, ulaşılamayanlar, gizlilik + eşik.
// Kitle hesaplanırken sayı yerine dönen ikon gösterilir.
import { useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, ShieldCheck, TriangleAlert, UserRound, Users } from 'lucide-react';
import type { AudiencePreview, WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { audienceEmpty, type WizardState } from './state';
import { UnreachableModal } from './UnreachableModal';

interface Props {
  s: WizardState;
  meta: WizardMeta;
  preview?: AudiencePreview;
  loading: boolean;
}

const nf = new Intl.NumberFormat('tr-TR');

export function SummaryPanel({ s, meta, preview: pv, loading }: Props) {
  const { t } = useTranslation('panel');
  const wide = useMediaQuery('(min-width: 1100px)');
  const [open, setOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  const empty = audienceEmpty(s.audience);
  const sms = s.channels.includes('sms');
  const portalOnly = s.channels.length === 1 && s.channels[0] === 'portal';

  const total = loading && !pv ? <Loader2 size={18} className="ui-spin" aria-label={t('wizard.sum.calculating')} /> : nf.format(empty ? 0 : pv?.total ?? 0);

  const body = (
    <>
      <p className="wz-sum__total">
        <Users size={18} aria-hidden="true" />
        <strong>{total}</strong> {t('wizard.sum.people')}
        {loading && pv && <Loader2 size={14} className="ui-spin muted" aria-label={t('wizard.sum.calculating')} />}
      </p>
      {empty && <p className="muted small">{t('wizard.sum.none')}</p>}
      {!empty && pv && (
        <>
          <ul className="wz-sum__list">
            {pv.sources.map((x, i) => (
              <li key={i}><span>{t(`wizard.src.${x.key}`, { name: x.label })}</span><span className="table__num">{nf.format(x.count)}</span></li>
            ))}
          </ul>
          {pv.duplicates > 0 && <p className="muted small">{t('wizard.sum.duplicates', { count: pv.duplicates })}</p>}
          {pv.excluded > 0 && <p className="muted small">{t('wizard.sum.excluded', { count: pv.excluded })}</p>}
          <ul className="wz-sum__warn">
            {sms && pv.noPhone > 0 && <li><TriangleAlert size={14} aria-hidden="true" />{t('wizard.sum.noPhone', { count: pv.noPhone })}</li>}
            {sms && pv.noSms > 0 && <li><TriangleAlert size={14} aria-hidden="true" />{t('wizard.sum.noSms', { count: pv.noSms })}</li>}
            {portalOnly && pv.noPortal > 0 && <li><TriangleAlert size={14} aria-hidden="true" />{t('wizard.sum.noPortal', { count: pv.noPortal })}</li>}
          </ul>
          {pv.unreachable > 0 && (
            <p className="wz-sum__unreach">
              {t('wizard.sum.unreachable', { count: pv.unreachable })}{' '}
              <button type="button" className="link-btn" onClick={() => setListOpen(true)}>{t('wizard.sum.seeList')}</button>
            </p>
          )}
        </>
      )}
      {sv && (
        <p className="wz-sum__privacy">
          {s.privacy === 'anonymous' ? <ShieldCheck size={16} aria-hidden="true" /> : <UserRound size={16} aria-hidden="true" />}
          {s.privacy === 'anonymous' ? t('wizard.sum.anon', { count: sv.threshold }) : t('surveys.filter.named')}
        </p>
      )}
      <UnreachableModal open={listOpen} list={pv?.unreachableList ?? []} onClose={() => setListOpen(false)} />
    </>
  );

  if (wide) {
    return (
      <aside className="wz-sum" aria-label={t('wizard.sum.title')} aria-live="polite">
        <h2 className="wz-sum__title">{t('wizard.sum.title')}</h2>
        {body}
      </aside>
    );
  }
  // Dar ekran: altta sabit çubuk, dokununca açılır
  return (
    <aside className={'wz-sumbar' + (open ? ' is-open' : '')} aria-label={t('wizard.sum.title')}>
      <button type="button" className="wz-sumbar__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Users size={16} aria-hidden="true" />
        <span>{t('wizard.sum.selected', { count: empty ? 0 : pv?.total ?? 0 })}</span>
        {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
      </button>
      {open && <div className="wz-sumbar__body">{body}</div>}
    </aside>
  );
}
