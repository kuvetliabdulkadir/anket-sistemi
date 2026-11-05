// Yönetici listesi: masaüstünde tablo, telefonda kart. Ad bağlantıdır (detaya gider). Satır menüsü dışarıdan gelir.
// Kolonlar (tasarım 7.8.1): Ad · E-posta · Portal kimliği · Üst yönetici · Yetki paketi · Gönderim kapsamı · Durum · Son giriş · ⋯
import { Link } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import type { ManagerListItem, ManagerStatus } from '@anket/api';
import { formatRelative, useTranslation } from '@anket/i18n';
import { Badge, type Tone } from '@anket/ui';
import { Menu, type MenuItem } from '../../surveys/editor/Menu';

const TONE: Record<ManagerStatus, Tone> = { active: 'success', pending: 'warning', inactive: 'neutral' };

export function StatusBadge({ status }: { status: ManagerStatus }) {
  const { t } = useTranslation('admin');
  return <Badge tone={TONE[status]}>{t(`mgr.status.${status}`)}</Badge>;
}

export function PackageCell({ m }: { m: ManagerListItem }) {
  const { t } = useTranslation('admin');
  if (m.isAdmin) return <span className="mgr-admin"><ShieldCheck size={14} aria-hidden="true" />{t('mgr.admin')}</span>;
  return <>{m.packageName ?? <span className="muted">{t('mgr.noPackage')}</span>}</>;
}

/** "Üretim Tesisi +2" / "Tüm şirket" / "Kapsam yok" */
export function useScopeText() {
  const { t } = useTranslation('admin');
  return (m: ManagerListItem) =>
    m.scopeSummary.first === null ? t('mgr.scopeAll') : !m.scopeSummary.first ? t('mgr.scopeNone')
      : m.scopeSummary.more ? t('mgr.scopeMore', { name: m.scopeSummary.first, more: m.scopeSummary.more }) : m.scopeSummary.first;
}

const last = (iso: string | null, never: string) => (iso ? formatRelative(iso) : never);

interface Props {
  items: ManagerListItem[];
  menu: (m: ManagerListItem) => MenuItem[];
}

export function ManagerTable({ items, menu }: Props) {
  const { t } = useTranslation('admin');
  const scope = useScopeText();
  const c = (k: string) => t(`mgr.col.${k}`);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{c('name')}</th>
            <th scope="col">{c('portal')}</th>
            <th scope="col">{c('parent')}</th>
            <th scope="col">{c('package')}</th>
            <th scope="col">{c('scope')}</th>
            <th scope="col">{c('status')}</th>
            <th scope="col">{c('lastLogin')}</th>
            <th scope="col"><span className="sr-only">{c('actions')}</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((m) => (
            <tr key={m.id} className={m.status === 'inactive' ? 'is-dim' : undefined}>
              <td>
                <div className="table__main">
                  <Link className="table__link" to={`/yoneticiler/${m.id}`}>{m.name}</Link>
                  <span className="table__sub">{m.email || '—'}</span>
                </div>
              </td>
              <td className="table__num">{m.portalSub}</td>
              <td>{m.parentName ?? '—'}</td>
              <td><PackageCell m={m} /></td>
              <td>{scope(m)}</td>
              <td><StatusBadge status={m.status} /></td>
              <td className="wdate">{last(m.lastLoginAt, t('mgr.never'))}</td>
              <td className="num"><Menu label={t('mgr.menu', { name: m.name })} items={menu(m)} backLabel={t('mgr.back')} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ManagerCards({ items, menu }: Props) {
  const { t } = useTranslation('admin');
  const scope = useScopeText();
  return (
    <ul className="scards">
      {items.map((m) => (
        <li key={m.id} className="scard">
          <div className="scard__head">
            <div className="table__main">
              <Link className="table__link" to={`/yoneticiler/${m.id}`}>{m.name}</Link>
              <span className="table__sub">{m.portalSub}</span>
            </div>
            <Menu label={t('mgr.menu', { name: m.name })} items={menu(m)} backLabel={t('mgr.back')} />
          </div>
          <div className="scard__badges"><StatusBadge status={m.status} /></div>
          <dl className="wcard__facts">
            <div><dt>{t('mgr.col.package')}</dt><dd><PackageCell m={m} /></dd></div>
            <div><dt>{t('mgr.col.scope')}</dt><dd>{scope(m)}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
