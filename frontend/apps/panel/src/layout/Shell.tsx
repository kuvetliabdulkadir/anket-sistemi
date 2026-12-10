// Panel iskeleti: sol menü + üst bar + sayfa içeriği.
// Yönetim yetkisi olmayan çalışanda sol menü yoktur.
import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import type { Me } from '@anket/api';
import { BrandLogo } from '@anket/ui';
import { useTranslation } from '@anket/i18n';
import { hasManagement } from '../auth';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

const COLLAPSE_KEY = 'anket-sidebar-collapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

export function Shell({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const { pathname } = useLocation();
  const [shownPath, setShownPath] = useState(pathname);
  const switching = shownPath !== pathname;
  useEffect(() => {
    if (!switching) return;
    const timer = window.setTimeout(() => setShownPath(pathname), 350);
    return () => window.clearTimeout(timer);
  }, [pathname, switching]);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const withMenu = hasManagement(me);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); // yalnız görünüm tercihi
    } catch {
      /* yazılamazsa önemli değil */
    }
  }

  const loading = (
    <div className="page-loading" role="status" aria-label={t('loading')}>
      <BrandLogo className="boot-screen__logo" />
    </div>
  );

  return (
    <div className="shell">
      {withMenu && (
        <>
          {/* Masaüstü/tablet: sabit menü */}
          <div className="shell__side">
            <Sidebar me={me} collapsed={collapsed} onToggle={toggle} />
          </div>
          {/* Telefon: çekmece */}
          {mobileOpen && (
            <div className="drawer-backdrop drawer-backdrop--left" onClick={() => setMobileOpen(false)}>
              <div onClick={(e) => e.stopPropagation()}>
                <Sidebar me={me} collapsed={false} onToggle={() => setMobileOpen(false)} onNavigate={() => setMobileOpen(false)} />
              </div>
            </div>
          )}
        </>
      )}
      <div className="main">
        <Topbar me={me} onOpenMenu={withMenu ? () => setMobileOpen(true) : undefined} />
        {switching && loading}
        <main hidden={switching} className={'content' + (withMenu ? '' : ' content--narrow')}>
          {/* Amblem görünürken hedef sayfanın kodu ve verileri yüklenmeye başlar. */}
          <Suspense key={pathname.split('/')[1]} fallback={switching ? null : loading}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
