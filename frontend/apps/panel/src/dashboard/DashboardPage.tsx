// Genel Bakış (tasarım 7.1, "/"): yöneticinin KENDİ anketlerinin durumu tek bakışta.
//
// Dosya haritası (dashboard/):
//   DashboardPage.tsx    bu sayfa: başlık + dönem + yerleşim; hiç anket yoksa karşılama
//   queries.ts           kart sorguları + dönem (adreste ?donem=)
//   PeriodPicker.tsx     dönem seçici       KpiCards.tsx   4 KPI kartı
//   DashCard.tsx         kart çerçevesi (yükleniyor / kart içi hata)
//   trend/               katılım eğilimi: TrendCard, TrendCharts (Recharts), TrendTable, format
//   ActiveSurveysCard.tsx  RecentWavesCard.tsx  SideCards.tsx (Yaklaşan, Otomatik, Sistem)
//   WelcomeEmpty.tsx     hiç anket yokken karşılama
import { Link } from 'react-router';
import { Plus } from 'lucide-react';
import type { Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, ErrorState } from '@anket/ui';
import { can } from '../auth';
import { ActiveSurveysCard } from './ActiveSurveysCard';
import { KpiCards } from './KpiCards';
import { PeriodPicker } from './PeriodPicker';
import { useDashSummary, usePeriod } from './queries';
import { RecentWavesCard } from './RecentWavesCard';
import { AutomationCard, SystemCard, UpcomingCard } from './SideCards';
import { TrendCard } from './trend/TrendCard';
import { WelcomeEmpty } from './WelcomeEmpty';
import '../surveys/list/list.css'; // katılım ve kilit hücreleri
import './dashboard.css';

export function DashboardPage({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const [period, setPeriod] = usePeriod();
  const summary = useDashSummary(period);
  const canCreate = can(me, 'survey.create');

  const head = (
    <div className="page-head dash-head">
      <div>
        <h1 className="page-title">{t('menu.dashboard')}</h1>
        <p className="page-subtitle">{t('dash.welcome', { name: me.name })}</p>
      </div>
      <div className="dash-head__right">
        <PeriodPicker value={period} onChange={setPeriod} />
        {canCreate && (
          <Link to="/anketler/yeni">
            <Button icon={Plus}>{t('surveys.new')}</Button>
          </Link>
        )}
      </div>
    </div>
  );

  // Hiç anket yoksa tüm alan yerine karşılama
  if (summary.data && !summary.data.hasAnySurvey) {
    return (
      <>
        {head}
        <WelcomeEmpty canCreate={canCreate} />
      </>
    );
  }

  return (
    <>
      {head}
      {summary.isError ? (
        <ErrorState title={t('dash.cardError')} action={<Button variant="secondary" onClick={() => summary.refetch()}>{t('error.retry')}</Button>} />
      ) : (
        <KpiCards data={summary.data} loading={summary.isLoading} />
      )}
      <TrendCard period={period} />
      {/* İki bağımsız sütun: kart yükseklikleri birbirini itmez */}
      <div className="dash-grid">
        <div className="dash-grid__col">
          <ActiveSurveysCard />
          <RecentWavesCard period={period} />
        </div>
        <div className="dash-grid__col">
          <UpcomingCard />
          <AutomationCard />
          {me.isAdmin && <SystemCard />}
        </div>
      </div>
    </>
  );
}
