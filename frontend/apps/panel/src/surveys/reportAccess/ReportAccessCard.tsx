// Anket detayı → Genel: "Rapor erişimi" kartı. Modu ve listeyi gösterir.
// Yönetim rapor sayfasındadır: raporu olan ankette düğme oraya götürür (?erisim=1 çekmeceyi açar).
// Taslak / planlı ankette rapor sayfası henüz yok; çekmece burada açılır.
// Uç yalnız sahibe açıktır; detay sayfası zaten yalnız sahibin anketini gösterir.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Users } from 'lucide-react';
import type { SurveyStatus } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, Skeleton } from '@anket/ui';
import { useReportAccess } from '../queries';
import { ReportAccessDrawer } from './ReportAccessDrawer';

/** Rapor sayfası açılabilen durumlar */
const RAPORLU: SurveyStatus[] = ['active', 'finished', 'archived'];

export function ReportAccessCard({ surveyId, status }: { surveyId: string; status: SurveyStatus }) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const { data, isLoading, isError } = useReportAccess(surveyId);
  const [open, setOpen] = useState(false);
  const raporda = RAPORLU.includes(status);

  return (
    <section className="ui-card detail-card" aria-labelledby="dg-access">
      <div className="detail-card__head">
        <h2 id="dg-access" className="detail-card__title">{t('reportAccess.title')}</h2>
        {data && (
          <Button variant="secondary" size="sm" icon={Users}
            onClick={() => (raporda ? navigate(`/raporlar/${surveyId}?erisim=1`) : setOpen(true))}>
            {t(raporda ? 'reportAccess.manageOnReport' : 'reportAccess.manage')}
          </Button>
        )}
      </div>
      {isLoading && <Skeleton height={48} />}
      {isError && <p className="muted">{t('reportAccess.loadError')}</p>}
      {data && (
        <>
          <p>
            <Badge tone={data.mode === 'restricted' ? 'warning' : 'neutral'}>{t(`reportAccess.mode.${data.mode}`)}</Badge>
          </p>
          <p className="muted small">{t(`reportAccess.mode.${data.mode}Text`)}</p>
          {data.mode === 'restricted' && (
            data.viewers.length === 0 ? (
              <p>{t('reportAccess.onlyOwner')}</p>
            ) : (
              <>
                <p>{t('reportAccess.viewersCount', { count: data.viewers.length })}</p>
                <ul className="ra-viewers">
                  {data.viewers.map((v) => <li key={v.id}>{v.name}</li>)}
                </ul>
              </>
            )
          )}
          {!raporda && <ReportAccessDrawer surveyId={surveyId} open={open} current={data} onClose={() => setOpen(false)} />}
        </>
      )}
    </section>
  );
}
