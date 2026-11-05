// "Aktif anketlerim" kartı: son günü en yakın 5 aktif anket + "Tümünü gör".
// Dönem seçicisinden etkilenmez. Kilitli ankette sayı yok, yalnız kilit + "Kilitli" (K16).
import { Link, useNavigate } from 'react-router';
import { BarChart3, Lock, Send } from 'lucide-react';
import type { SurveyListQuery } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { PrivacyBadge } from '@anket/ui';
import { useSurveyList } from '../surveys/queries';
import { Deadline, Participation } from '../surveys/list/cells';
import { DashCard } from './DashCard';

const QUERY: SurveyListQuery = { status: 'active', sort: 'deadline' };

export function ActiveSurveysCard() {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useSurveyList(QUERY);
  const items = (data?.items ?? []).slice(0, 5);

  return (
    <DashCard
      title={t('dash.active.title')}
      action={<Link to="/anketler?durum=aktif" className="link-btn">{t('dash.active.seeAll')}</Link>}
      loading={isLoading}
      error={isError}
      onRetry={refetch}
    >
      {items.length === 0 ? (
        <p className="muted dcard__empty">{t('dash.active.empty')}</p>
      ) : (
        <ul className="dlist">
          {items.map((s) => (
            <li key={s.id} className="dlist__row dactive">
              <div className="dactive__main">
                <Link to={`/anketler/${s.id}`} className="table__link">{s.title}</Link>
                <PrivacyBadge anonymous={s.privacy === 'anonymous'} label={t(`surveys.filter.${s.privacy === 'anonymous' ? 'anonymous' : 'named'}`)} />
              </div>
              <Participation s={s} />
              <Deadline s={s} />
              <div className="dactive__acts">
                <button type="button" className="icon-btn" aria-label={`${t('surveys.actions.report')}: ${s.title}`} title={t('surveys.actions.report')} onClick={() => navigate(`/raporlar/${s.id}`)}>
                  {s.locked ? <Lock size={16} /> : <BarChart3 size={16} />}
                </button>
                <button type="button" className="icon-btn" aria-label={`${t('surveys.actions.dispatchDetail')}: ${s.title}`} title={t('surveys.actions.dispatchDetail')} onClick={() => navigate(`/gonderimler?anket=${s.id}`)}>
                  <Send size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}
