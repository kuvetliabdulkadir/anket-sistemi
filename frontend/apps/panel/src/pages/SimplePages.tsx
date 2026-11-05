// Küçük ortak sayfalar: yetki kontrolü, yetkisiz, bulunamadı, henüz yapılmamış ekran.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Construction } from 'lucide-react';
import type { Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ForbiddenState } from '@anket/ui';

/** Sayfayı yalnız yetkisi olana gösterir; adresi elle yazan yetkisiz kişi "yetkiniz yok" görür */
export function Guard({ me, allow, children }: { me: Me; allow: (me: Me) => boolean; children: ReactNode }) {
  const { t } = useTranslation('panel');
  if (!allow(me)) return <ForbiddenState title={t('forbidden.title')} text={t('forbidden.text')} />;
  return <>{children}</>;
}

/** Tanıtımda henüz yapılmamış ekranlar için yer tutucu */
export function Placeholder({ titleKey, step }: { titleKey: string; step?: number }) {
  const { t } = useTranslation('panel');
  return (
    <>
      <h1 className="page-title">{t(`menu.${titleKey}`)}</h1>
      <EmptyState icon={Construction} title={t('placeholder.title')} text={t('placeholder.text', { step: step ?? '' })} />
    </>
  );
}

export function NotFound() {
  const { t } = useTranslation('panel');
  return (
    <EmptyState
      title={t('notFound.title')}
      action={<Link to="/"><Button variant="secondary">{t('notFound.back')}</Button></Link>}
    />
  );
}
