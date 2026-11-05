// Giriş ekranı (tasarım F-01): anket adı, gizlilik kartı, açıklama, süre/soru/son gün, başla butonu.
// Kişinin adı hiçbir yerde yazmaz.
import { useState } from 'react';
import { CalendarDays, Clock, ListChecks, ShieldCheck, UserRound } from 'lucide-react';
import type { FillSurvey } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { BottomSheet } from '../components/BottomSheet';
import { Layout } from '../components/Layout';
import { HowProtected, PrivacyPoints } from '../components/PrivacyPoints';

interface Props {
  survey: FillSurvey;
  questionCount: number;
  hasDraft: boolean;
  starting: boolean;
  onStart: () => void;
  onRestart: () => void;
  onHelp: () => void;
}

const LONG_TEXT = 600; // bundan uzun açıklama "devamını oku" ile katlanır

export function IntroScreen({ survey, questionCount, hasDraft, starting, onStart, onRestart, onHelp }: Props) {
  const { t } = useTranslation('fill');
  const [howOpen, setHowOpen] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const anonymous = survey.privacy === 'anonymous';
  // Son güne kalan gün; 48 saatten azsa turuncu
  const msLeft = new Date(survey.deadline).getTime() - Date.now();
  const daysLeft = Math.max(0, Math.floor(msLeft / 86400000));
  const urgent = msLeft < 48 * 3600000;
  const desc = survey.description ?? '';
  const longDesc = desc.length > LONG_TEXT;

  return (
    <Layout
      onHelp={onHelp}
      footer={
        <div className="footer-stack">
          <button type="button" className="btn btn--primary btn--lg btn--block" disabled={starting} onClick={onStart}>
            {hasDraft ? t('intro.resume') : t('intro.start')}
          </button>
          {hasDraft && (
            <button type="button" className="btn btn--ghost btn--block" onClick={() => setConfirmRestart(true)}>
              {t('intro.restart')}
            </button>
          )}
        </div>
      }
    >
      <h1 className="intro__title">{survey.title}</h1>
      {survey.subtitle && <p className="intro__subtitle">{survey.subtitle}</p>}

      {/* Gizlilik kartı: anonimde yeşil kalkan, isimlide turuncu kişi ikonu */}
      <section className={'privacy-card ' + (anonymous ? 'is-anonymous' : 'is-named')}>
        <h2 className="privacy-card__title">
          {anonymous ? <ShieldCheck size={22} aria-hidden="true" /> : <UserRound size={22} aria-hidden="true" />}
          {anonymous ? t('intro.anonymousTitle') : t('intro.namedTitle')}
        </h2>
        <PrivacyPoints privacy={survey.privacy} threshold={survey.threshold} />
        {anonymous && (
          <button type="button" className="link-btn" onClick={() => setHowOpen(true)}>
            {t('intro.howProtected')}
          </button>
        )}
      </section>

      {/* Açıklama yoksa bu bölüm hiç görünmez */}
      {desc && (
        <p className="intro__desc">
          {longDesc && !expanded ? desc.slice(0, LONG_TEXT) + '…' : desc}
          {longDesc && !expanded && (
            <button type="button" className="link-btn" onClick={() => setExpanded(true)}>{t('intro.readMore')}</button>
          )}
        </p>
      )}

      <ul className="intro__facts">
        <li><Clock size={18} aria-hidden="true" />{t('intro.minutes', { count: survey.estimatedMinutes })}</li>
        <li><ListChecks size={18} aria-hidden="true" />{t('intro.questions', { count: questionCount })}</li>
        <li className={urgent ? 'is-urgent' : ''}>
          <CalendarDays size={18} aria-hidden="true" />
          {t('intro.deadline', { date: formatDate(survey.deadline) })}
          {urgent && <span> · {t('intro.daysLeft', { count: daysLeft })}</span>}
        </li>
      </ul>

      <BottomSheet open={howOpen} title={t('intro.howTitle')} onClose={() => setHowOpen(false)}>
        <HowProtected />
      </BottomSheet>

      <BottomSheet open={confirmRestart} title={t('intro.restartConfirmTitle')} onClose={() => setConfirmRestart(false)}>
        <p className="sheet__text">{t('intro.restartConfirmText')}</p>
        <div className="sheet__actions">
          <button type="button" className="btn btn--secondary btn--lg" onClick={() => setConfirmRestart(false)}>
            {t('actions.cancel', { ns: 'common' })}
          </button>
          <button
            type="button"
            className="btn btn--danger btn--lg"
            onClick={() => {
              setConfirmRestart(false);
              onRestart();
            }}
          >
            {t('intro.restartConfirmOk')}
          </button>
        </div>
      </BottomSheet>
    </Layout>
  );
}
