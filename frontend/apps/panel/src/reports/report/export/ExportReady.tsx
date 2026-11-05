// Bildirimden gelinince (?cikti=işKimliği) raporun üstünde "Çıktınız hazır: dosya-adı [İndir]" bandı.
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { reportsApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { useExport } from './useExport';

export function ExportReady({ jobId }: { jobId: string }) {
  const { t } = useTranslation('panel');
  const { download } = useExport();
  const { data: job } = useQuery({ queryKey: ['reports', 'export', jobId], queryFn: () => reportsApi.getExport(jobId), retry: false });
  if (!job || job.status !== 'ready') return null;
  return (
    <p className="export-ready" role="status">
      <span>{t('reports.export.ready', { name: job.fileName })}</span>
      <Button size="sm" icon={Download} onClick={() => download(job)}>{t('reports.export.download')}</Button>
    </p>
  );
}
