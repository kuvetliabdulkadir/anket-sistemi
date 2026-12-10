// Anket detayı → Genel: "Rapor erişimi" kartı. Modu ve listeyi gösterir.
// Kişi ekleme/çıkarma burada yapılır (çekmece). Rapor sayfasındaki düğme ?erisim=1 ile buraya getirir; çekmece kendiliğinden açılır.
// Uç yalnız sahibe açıktır; detay sayfası zaten yalnız sahibin anketini gösterir.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Users } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, Skeleton } from '@anket/ui';
import { useReportAccess } from '../queries';
import { ReportAccessDrawer } from './ReportAccessDrawer';

export function ReportAccessCard({ surveyId }: { surveyId: string }) {
  const { t } = useTranslation('panel');
  const { data, isLoading, isError } = useReportAccess(surveyId);
  const [sp, setSp] = useSearchParams();
  // Rapordan gelindiyse çekmece bir kez açılır, parametre adresten silinir
  const [open, setOpen] = useState(() => sp.get('erisim') === '1');
  useEffect(() => {
    if (!sp.get('erisim')) return;
    setSp((prev) => { const next = new URLSearchParams(prev); next.delete('erisim'); return next; }, { replace: true });
  }, []);

  return (
    <section className="ui-card detail-card" aria-labelledby="dg-access">
      <div className="detail-card__head">
        <h2 id="dg-access" className="detail-card__title">{t('reportAccess.title')}</h2>
        {data && (
          <Button variant="secondary" size="sm" icon={Users} onClick={() => setOpen(true)}>
            {t('reportAccess.manage')}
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
          <ReportAccessDrawer surveyId={surveyId} open={open} current={data} onClose={() => setOpen(false)} />
        </>
      )}
    </section>
  );
}
