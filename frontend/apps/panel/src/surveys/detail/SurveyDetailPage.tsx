// Anket detayı (tasarım 7.2.1, /anketler/:id): Genel · Gönderimler · Rapor sekmeleri.
// Sağ üstte duruma göre ana eylem (taslak: Gönder, diğerleri: Rapor) ve ⋯ menüsü (listedekiyle aynı eylemler).
// Rapor sekmesi (Adım 6) tanıtımda yer tutucu.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, BarChart3, Lock, Pencil, Send } from 'lucide-react';
import { ApiError } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, PrivacyBadge, Skeleton } from '@anket/ui';
import { can, useMe } from '../../auth';
import { SurveyWavesTab } from '../../dispatches/SurveyWavesTab';
import { Menu } from '../editor/Menu';
import { useSurveyDetail } from '../queries';
import { StatusWithHint, SubLine } from '../list/cells';
import { useSurveyActions } from '../list/useSurveyActions';
import { GeneralTab } from './GeneralTab';
import '../list/list.css';
import './detail.css';

// Rapor ayrı sayfadadır (/raporlar/:id); "Rapor" düğmesi oraya gider
type Tab = 'general' | 'dispatches';
const TABS: Tab[] = ['general', 'dispatches'];
const TAB_KEY: Record<Tab, string> = { general: 'tabGeneral', dispatches: 'tabDispatches' };

export function SurveyDetailPage() {
  const { t } = useTranslation('panel');
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: s, isLoading, error, refetch } = useSurveyDetail(id);
  const actions = useSurveyActions();
  const { data: me } = useMe();
  const [tab, setTab] = useState<Tab>('general');

  const back = (
    <Link to="/anketler" className="back-link">
      <ArrowLeft size={16} aria-hidden="true" />
      {t('surveyDetail.back')}
    </Link>
  );

  if (isLoading) {
    return (
      <>
        {back}
        <Skeleton height={36} width={320} />
        <div className="list-skeleton" style={{ marginTop: 24 }}><Skeleton height={220} /></div>
      </>
    );
  }
  if (error instanceof ApiError && error.status === 404) {
    return <EmptyState title={t('surveyDetail.notFoundTitle')} text={t('surveyDetail.notFoundText')} action={back} />;
  }
  if (error || !s) {
    return <ErrorState title={t('surveyDetail.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;
  }

  const primary =
    s.status === 'draft' ? (
      <>
        <Button variant="secondary" icon={Pencil} onClick={() => navigate(`/anketler/${s.id}/duzenle`)}>{t('surveyDetail.edit')}</Button>
        <Button icon={Send} onClick={() => navigate(`/gonderimler/yeni?anket=${s.id}`)}>{t('surveyDetail.send')}</Button>
      </>
    ) : s.status === 'scheduled' ? null : (
      <Button icon={s.locked ? Lock : BarChart3} onClick={() => navigate(`/raporlar/${s.id}`)}>{t('surveyDetail.report')}</Button>
    );

  return (
    <>
      {back}
      <div className="page-head detail-head">
        <div className="detail-head__title">
          <h1 className="page-title">{s.title}</h1>
          <div className="detail-head__meta">
            <StatusWithHint s={s} />
            <PrivacyBadge anonymous={s.privacy === 'anonymous'} label={t(`surveys.filter.${s.privacy === 'anonymous' ? 'anonymous' : 'named'}`)} />
            <SubLine s={s} />
          </div>
        </div>
        <div className="detail-head__actions">
          {primary}
          <Menu label={actions.menuLabel(s)} items={actions.itemsFor(s)} backLabel={t('surveys.actions.back')} />
        </div>
      </div>

      <div className="stabs" role="tablist" aria-label={t('surveyDetail.tabsLabel')}>
        {TABS.map((k) => (
          <button
            key={k}
            id={`dtab-${k}`}
            type="button"
            role="tab"
            aria-selected={tab === k}
            aria-controls={`dpanel-${k}`}
            className={'stabs__tab' + (tab === k ? ' is-active' : '')}
            onClick={() => setTab(k)}
          >
            {t(`surveyDetail.${TAB_KEY[k]}`)}
          </button>
        ))}
      </div>

      <section id={`dpanel-${tab}`} role="tabpanel" aria-labelledby={`dtab-${tab}`}>
        {tab === 'general' && (
          <GeneralTab s={s} onPreview={() => actions.preview(s)} />
        )}
        {tab === 'dispatches' && <SurveyWavesTab surveyId={s.id} canSend={can(me, 'dispatch.send') && s.status !== 'draft'} />}
      </section>

      {actions.dialogs}
    </>
  );
}
