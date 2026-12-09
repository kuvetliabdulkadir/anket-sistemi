// Rapor başlığında "Erişimi yönet": yalnız anket sahibine görünür, rapor erişimi çekmecesini açar.
// Anket sayfasındaki karttan ?erisim=1 ile gelinirse çekmece kendiliğinden açılır.
import { useState } from 'react';
import { Users } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { useReportAccess } from '../../surveys/queries';
import { ReportAccessDrawer } from '../../surveys/reportAccess/ReportAccessDrawer';

export function ReportAccessButton({ surveyId, autoOpen }: { surveyId: string; autoOpen: boolean }) {
  const { t } = useTranslation('panel');
  const { data } = useReportAccess(surveyId);
  const [open, setOpen] = useState(autoOpen);

  return (
    <>
      <Button variant="secondary" icon={Users} disabled={!data} onClick={() => setOpen(true)}>{t('reportAccess.manage')}</Button>
      {data && <ReportAccessDrawer surveyId={surveyId} open={open} current={data} onClose={() => setOpen(false)} />}
    </>
  );
}
