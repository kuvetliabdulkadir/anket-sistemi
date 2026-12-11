// Gruplar sekmesi (tasarım 7.6.3, "/kisiler/gruplar"): Grup adı · Tür · Üye sayısı · Oluşturan · Son kullanım · Durum.
// Satıra tıklayınca grup çekmecesi (üyeler / kural / kullanıldığı gönderimler) açılır. Telefonda tablo yerine kart.
import { useState } from 'react';
import { Plus, UsersRound } from 'lucide-react';
import { formatDate, useTranslation } from '@anket/i18n';
import type { GroupSummary } from '@anket/api';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { can, useMe } from '../../auth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { PeopleTabs } from '../PeopleTabs';
import { useGroups } from '../queries';
import { GroupDrawer } from './GroupDrawer';
import '../../surveys/list/list.css';
import '../../dispatches/dispatches.css';
import '../people.css';
import '../import/import.css';

const nf = new Intl.NumberFormat('tr-TR');

export function GroupsPage() {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.grp.${k}`, o ?? {});
  const { data: me } = useMe();
  // Grup yazma izni yoksa "Grup oluştur" hiç çizilmez: eskiden düğme görünüyordu ve 403 dönüyordu
  const canManage = can(me, 'groups.manage');
  const { data, isLoading, isError, refetch } = useGroups();
  const [open, setOpen] = useState<{ id: string | null } | null>(null);
  const wide = useMediaQuery('(min-width: 900px)');

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.people')}</h1>
        {/* Liste boşken düğme yalnız boş ekranda görünür */}
        {canManage && data?.length !== 0 && <Button icon={Plus} onClick={() => setOpen({ id: null })}>{f('create')}</Button>}
      </div>
      <PeopleTabs />
      {isLoading ? <Skeleton height={240} /> : isError || !data ? (
        <ErrorState title={f('loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      ) : data.length === 0 ? (
        <EmptyState icon={UsersRound} title={f('empty')} text={f('emptyText')} action={canManage ? <Button onClick={() => setOpen({ id: null })}>{f('create')}</Button> : undefined} />
      ) : !wide ? (
        <GroupCards items={data} onOpen={(id) => setOpen({ id })} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{f('col.name')}</th><th scope="col">{f('col.kind')}</th><th scope="col" className="num">{f('col.members')}</th>
                <th scope="col">{f('col.createdBy')}</th><th scope="col">{f('col.lastUsed')}</th><th scope="col">{f('col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((g) => (
                <tr key={g.id} className={g.active ? undefined : 'is-dim'}>
                  <td>
                    <div className="table__main">
                      <button type="button" className="table__link link-btn" onClick={() => setOpen({ id: g.id })}>{g.name}</button>
                      {g.description && <span className="table__sub">{g.description}</span>}
                    </div>
                  </td>
                  <td><Badge tone={g.kind === 'dynamic' ? 'info' : 'neutral'}>{f(`kinds.${g.kind}`)}</Badge></td>
                  <td className="num table__num">
                    {nf.format(g.members)}
                    {g.outOfScope > 0 && <span className="table__sub">{f('outShort', { count: g.outOfScope })}</span>}
                  </td>
                  <td>{g.createdBy}</td>
                  <td className="table__num wdate">{g.lastUsedAt ? formatDate(g.lastUsedAt, { day: 'numeric', month: 'short' }) : <span className="muted">{f('never')}</span>}</td>
                  <td><Badge tone={g.active ? 'success' : 'neutral'}>{t(g.active ? 'people.active' : 'people.inactive')}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <GroupDrawer open={!!open} id={open?.id ?? null} onClose={() => setOpen(null)} />
    </>
  );
}

/** Telefon: kart (ad + açıklama, tür ve durum rozeti, üye sayısı, son kullanım) */
function GroupCards({ items, onOpen }: { items: GroupSummary[]; onOpen: (id: string) => void }) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.grp.${k}`, o ?? {});
  return (
    <ul className="scards">
      {items.map((g) => (
        <li key={g.id} className={'scard' + (g.active ? '' : ' is-dim')}>
          <div className="table__main">
            <button type="button" className="table__link link-btn" onClick={() => onOpen(g.id)}>{g.name}</button>
            {g.description && <span className="table__sub">{g.description}</span>}
          </div>
          <div className="scard__badges">
            <Badge tone={g.kind === 'dynamic' ? 'info' : 'neutral'}>{f(`kinds.${g.kind}`)}</Badge>
            {!g.active && <Badge>{t('people.inactive')}</Badge>}
          </div>
          <dl className="wcard__facts">
            <div><dt>{f('col.members')}</dt><dd className="table__num">{nf.format(g.members)}</dd></div>
            <div><dt>{f('col.lastUsed')}</dt><dd>{g.lastUsedAt ? formatDate(g.lastUsedAt, { day: 'numeric', month: 'short' }) : f('never')}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
