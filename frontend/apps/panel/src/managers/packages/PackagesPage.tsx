// Yetki paketleri (tasarım 7.8.4, "/yoneticiler/paketler"): hazır paketler (düzenlenemez, kopyalanabilir) ve özel paketler.
// Kart: ad, açıklama, yetki sayısı, kullanan kişi sayısı. Yeni paket, düzenle (özel), kopyala.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Lock, Package, Pencil, Plus } from 'lucide-react';
import { packagesApi, type RolePackage } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, Skeleton } from '@anket/ui';
import { AdminLoadError } from '../../components/AdminLoadError';
import { useToast } from '../../toast';
import { ManagersTabs } from '../ManagersTabs';
import { refreshManagers, useCatalog, usePackages } from '../queries';
import { PackageModal } from './PackageModal';
import '../../surveys/list/list.css';
import '../managers.css';

export function PackagesPage() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const catalog = useCatalog().data;
  const { data, isLoading, isError, error, refetch } = usePackages();
  const [edit, setEdit] = useState<{ pkg: RolePackage | null } | null>(null);
  const sensitive = new Set(catalog?.groups.flatMap((g) => g.perms.filter((p) => p.sensitive).map((p) => p.code)) ?? []);

  // Kopyalama sürerken düğme kilitli: arka arkaya basınca çift kopya açılmasın
  const [copying, setCopying] = useState<string | null>(null);

  async function duplicate(p: RolePackage) {
    if (copying) return;
    setCopying(p.id);
    try {
      const n = await packagesApi.duplicate(p.id);
      refreshManagers(qc);
      toast(t('mgr.pkg.toast.copied', { name: n.name }));
    } catch {
      toast(t('mgr.err.save'));
    } finally {
      setCopying(null);
    }
  }

  const card = (p: RolePackage) => {
    const sens = p.permissions.filter((x) => sensitive.has(x)).length;
    return (
      <li key={p.id} className="ui-card pkgcard">
        <div className="pkgcard__head">
          <h3>{p.name}</h3>
          {p.builtIn && <Badge><Lock size={12} aria-hidden="true" /> {t('mgr.pkg.builtIn')}</Badge>}
        </div>
        <p className="muted small">{p.description || '—'}</p>
        <p className="pkgcard__facts small">
          <span>{t('mgr.pkg.permCount', { count: p.permissions.length })}</span>
          {sens > 0 && <span className="pkgcard__sens"><Lock size={12} aria-hidden="true" />{t('mgr.pkg.sensCount', { count: sens })}</span>}
          <Link to={`/yoneticiler?paket=${p.id}`} className="link-btn">{t('mgr.pkg.userCount', { count: p.userCount })}</Link>
        </p>
        <div className="pkgcard__acts">
          {!p.builtIn && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit({ pkg: p })}>{t('mgr.pkg.edit')}</Button>}
          <Button size="sm" variant="ghost" icon={Copy} loading={copying === p.id} disabled={copying !== null} onClick={() => duplicate(p)}>{t('mgr.pkg.copy')}</Button>
        </div>
      </li>
    );
  };

  const list = data ?? [];
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('mgr.title')}</h1>
        <div className="page-head__acts"><Button icon={Plus} onClick={() => setEdit({ pkg: null })} disabled={!catalog}>{t('mgr.pkg.new')}</Button></div>
      </div>
      <ManagersTabs />
      {isLoading ? (
        <div className="pkggrid">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={150} />)}</div>
      ) : isError ? (
        <AdminLoadError error={error} title={t('mgr.pkg.loadError')} onRetry={refetch} />
      ) : !list.length ? (
        <EmptyState icon={Package} title={t('mgr.pkg.empty')} />
      ) : (
        <>
          {/* Hazır paket kurumun elinde değil: yoksa başlığı da basmıyoruz, boş başlık kalmasın. */}
          {list.some((p) => p.builtIn) && (
            <>
              <h2 className="pkg-sec">{t('mgr.pkg.builtInTitle')}</h2>
              <ul className="pkggrid">{list.filter((p) => p.builtIn).map(card)}</ul>
            </>
          )}
          <h2 className="pkg-sec">{t('mgr.pkg.customTitle')}</h2>
          {list.some((p) => !p.builtIn) ? <ul className="pkggrid">{list.filter((p) => !p.builtIn).map(card)}</ul> : <p className="muted">{t('mgr.pkg.noCustom')}</p>}
        </>
      )}
      {catalog && <PackageModal open={!!edit} pkg={edit?.pkg ?? null} catalog={catalog} onClose={() => setEdit(null)} />}
    </>
  );
}
