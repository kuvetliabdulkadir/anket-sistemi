// Panel iskeleti: sol menü + üst bar + sayfa içeriği.
// Yönetim yetkisi olmayan çalışanda sol menü yoktur.
import { Suspense, useState } from 'react';
import { Outlet } from 'react-router';
import type { Me } from '@anket/api';
import { Skeleton } from '@anket/ui';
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
        <main className={'content' + (withMenu ? '' : ' content--narrow')}>
          {/* Sayfalar ihtiyaç anında yüklenir; yüklenirken menü ve üst bar yerinde kalır */}
          <Suspense
            fallback={
              <div className="page-loading" role="status">
                <Skeleton height={240} />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
