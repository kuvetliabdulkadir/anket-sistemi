// Rapor başlığında "Erişimi yönet": anket sahibine ve süper yöneticiye görünür.
// Sahip için yönetim anket sayfasındadır; düğme oraya götürür (?erisim=1 çekmeceyi açar).
// Süper yönetici başkasının anket sayfasını açamaz; çekmece burada açılır.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Users } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { useReportAccess } from '../../surveys/queries';
import { ReportAccessDrawer } from '../../surveys/reportAccess/ReportAccessDrawer';

export function ReportAccessButton({ surveyId, isOwner }: { surveyId: string; isOwner: boolean }) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();

  if (isOwner) {
    return (
      <Button variant="secondary" icon={Users} onClick={() => navigate(`/anketler/${surveyId}?erisim=1`)}>
        {t('reportAccess.manageOnSurvey')}
      </Button>
    );
  }
  return <DrawerButton surveyId={surveyId} />;
}

/** Süper yönetici: çekmece rapor sayfasında açılır */
function DrawerButton({ surveyId }: { surveyId: string }) {
  const { t } = useTranslation('panel');
  const { data } = useReportAccess(surveyId);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="secondary" icon={Users} disabled={!data} onClick={() => setOpen(true)}>{t('reportAccess.manage')}</Button>
      {data && <ReportAccessDrawer surveyId={surveyId} open={open} current={data} onClose={() => setOpen(false)} />}
    </>
  );
}
