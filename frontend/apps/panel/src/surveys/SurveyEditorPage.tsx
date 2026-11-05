// Anket oluşturucu sayfası (/anketler/:id/duzenle): yalnız yükleme ve hata durumları.
// Editörün kendisi editor/Editor.tsx'te.
// Yalnız anketin sahibi açabilir; başkasının anketi "bulunamadı veya yetkiniz yok" gösterir (K2).
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Monitor } from 'lucide-react';
import { ApiError, surveysApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, ForbiddenState, Skeleton } from '@anket/ui';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { Editor } from './editor/Editor';
import { qk } from './queries';

export function SurveyEditorPage() {
  const { t } = useTranslation('panel');
  const { id = '' } = useParams();
  const wide = useMediaQuery('(min-width: 1024px)');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: qk.survey(id),
    queryFn: () => surveysApi.get(id),
    retry: false,
    staleTime: Infinity, // editör açıkken arka planda yeniden yükleme yok (kaydı editör yönetir)
    refetchOnWindowFocus: false,
  });

  const backBtn = <Link to="/anketler"><Button variant="secondary">{t('editor.backToList')}</Button></Link>;

  if (isLoading) {
    return (
      <div className="editor editor--loading">
        <Skeleton height={64} />
        <div className="ed-body"><Skeleton height={480} /><Skeleton height={480} /><Skeleton height={480} /></div>
      </div>
    );
  }
  if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
    return <ForbiddenState title={t('editor.notFound')} action={backBtn} />;
  }
  if (error || !data) {
    return <ErrorState title={t('editor.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;
  }
  // 1024px altında editör açılmaz (sürükle-bırak ve üç panel küçük ekranda verimli değil)
  if (!wide) return <EmptyState icon={Monitor} title={data.title} text={t('editor.narrow')} action={backBtn} />;

  // etag değişince (çakışma sonrası yükleme, yeni sürüm) editör sıfırdan kurulur
  return <Editor key={`${data.id}:${data.etag}`} initial={data} onReload={() => refetch()} />;
}
