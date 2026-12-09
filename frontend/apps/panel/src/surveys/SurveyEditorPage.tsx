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
  // 900px altında editör gizlenir (Windows %125 ölçekli 1280px ekran ~1024px görünür)
  const wide = useMediaQuery('(min-width: 900px)');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: qk.survey(id),
    queryFn: () => surveysApi.get(id),
    retry: false,
    staleTime: Infinity, // editör açıkken arka planda yeniden yükleme yok (kaydı editör yönetir)
    gcTime: 0, // otomatik kayıt bu önbelleği güncellemez; sayfaya her girişte taslak taze çekilir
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
  // etag değişince (çakışma sonrası yükleme, yeni sürüm) editör sıfırdan kurulur.
  // Dar ekranda editör kapatılmaz, yalnız gizlenir: yeniden kurulsa önbellekteki eski taslak/etag ile açılır (boş tuval, 409).
  return (
    <>
      <div className={'editor-wrap' + (wide ? '' : ' is-hidden')}>
        <Editor key={`${data.id}:${data.etag}`} initial={data} onReload={() => refetch()} />
      </div>
      {!wide && <EmptyState icon={Monitor} title={data.title} text={t('editor.narrow')} action={backBtn} />}
    </>
  );
}
