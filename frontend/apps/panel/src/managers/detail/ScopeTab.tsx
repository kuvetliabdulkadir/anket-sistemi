// Gönderim kapsamı sekmesi (tasarım 7.8.3): birim ağacı onay kutularıyla, kişi türleri, sağda canlı kişi sayısı.
// Seçilen birim alt birimlerini her zaman kapsar (sonradan eklenenler dahil); alt birimler "üst birimle seçili" görünür.
// Üst yöneticinin kapsamı dışındaki dallar soluk ve seçilemez.
import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { managersApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Skeleton } from '@anket/ui';
import { descendants, treeOrder } from '../../components/UnitSelect';
import { Note } from '../../components/formBits';
import { useDebounced } from '../../hooks/useDebounced';
import { usePersonRoles } from '../../hooks/usePersonRoles';
import { useUnitTree } from '../../people/queries';
import type { ManagerForm } from './useManagerForm';

export function ScopeTab({ f, errors }: { f: ManagerForm; errors: Record<string, string> }) {
  const { t } = useTranslation('admin');
  const form = f.form!;
  const tree = useUnitTree();
  // Kutular kurumun rol kataloğundan; pasif rol yalnız yöneticide zaten seçiliyse görünür.
  const { roles } = usePersonRoles();
  const rolSecenekleri = roles.filter((r) => r.status === 'active' || form.scope.types.includes(r.code));
  const units = (tree.data?.units ?? []).filter((u) => u.active);
  const scope = useDebounced(form.scope, 250);
  const preview = useQuery({
    queryKey: ['managers', 'scope', scope],
    queryFn: () => managersApi.scopePreview(scope),
    enabled: !form.isAdmin,
    placeholderData: (prev) => prev,
  });

  if (form.isAdmin) return <div className="mgr-tab"><Note>{t('mgr.scope.adminAll')}</Note></div>;

  const sel = new Set(form.scope.unitIds);
  const limU = f.limit.unitIds ? new Set(f.limit.unitIds) : null;
  const limT = f.limit.types;
  const byId = new Map(units.map((u) => [u.id, u]));
  /** Bir üst birimi seçili mi */
  const viaParent = (id: string) => {
    let p = byId.get(id)?.parentId ?? null;
    while (p) {
      if (sel.has(p)) return true;
      p = byId.get(p)?.parentId ?? null;
    }
    return false;
  };

  function toggleUnit(id: string, on: boolean) {
    const sub = descendants(units, id);
    const next = on ? [...form.scope.unitIds.filter((x) => !sub.has(x)), id] : form.scope.unitIds.filter((x) => x !== id);
    f.setScope({ ...form.scope, unitIds: next });
  }
  const toggleType = (x: string, on: boolean) =>
    f.setScope({ ...form.scope, types: on ? [...form.scope.types, x] : form.scope.types.filter((y) => y !== x) });

  const err = (k: string) => (errors[k] ? t(`mgr.err.scope.${k}.${errors[k]}`) : null);

  return (
    <div className="mgr-scope">
      <section className="ui-card detail-card">
        <h2 className="detail-card__title">{t('mgr.scope.units')}</h2>
        {err('units') && <Note tone="error">{err('units')}</Note>}
        {tree.isLoading ? <Skeleton height={240} /> : (
          <ul className="sctree">
            {treeOrder(units).map(([u, depth]) => {
              const outside = !!limU && !limU.has(u.id);
              const inherited = viaParent(u.id);
              const partial = !sel.has(u.id) && !inherited && [...descendants(units, u.id)].some((x) => x !== u.id && sel.has(x));
              return (
                <li key={u.id} style={{ paddingLeft: depth * 20 }} className={outside ? 'is-outside' : undefined} title={outside ? t('mgr.scope.outside') : undefined}>
                  <label>
                    <input type="checkbox" checked={sel.has(u.id) || inherited} disabled={outside || inherited}
                      ref={(el) => { if (el) el.indeterminate = partial; }} onChange={(e) => toggleUnit(u.id, e.target.checked)} />
                    <span>{u.name}</span>
                    <span className="utree__count">{u.total}</span>
                    {outside && <span className="sr-only">{t('mgr.scope.outside')}</span>}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small">{t('mgr.scope.childrenNote')}</p>
      </section>

      <aside className="mgr-scope__side">
        <section className="ui-card detail-card">
          <h2 className="detail-card__title">{t('mgr.scope.types')}</h2>
          {err('types') && <Note tone="error">{err('types')}</Note>}
          <div className="pform__groups">
            {rolSecenekleri.map((r) => {
              const x = r.code;
              const outside = !!limT && !limT.includes(x);
              return (
                <label key={x} title={outside ? t('mgr.scope.outside') : undefined} className={outside ? 'is-outside' : undefined}>
                  <input type="checkbox" checked={form.scope.types.includes(x)} disabled={outside && !form.scope.types.includes(x)} onChange={(e) => toggleType(x, e.target.checked)} />
                  {r.name}
                </label>
              );
            })}
          </div>
        </section>
        <section className="ui-card detail-card mgr-reach" aria-live="polite">
          <Users size={18} aria-hidden="true" />
          {preview.data ? (
            <div>
              <strong>{t('mgr.scope.reach', { count: preview.data.total })}</strong>
              <ul className="mgr-reach__types">
                {rolSecenekleri.filter((r) => form.scope.types.includes(r.code)).map((r) => <li key={r.code}>{r.name}: <span className="table__num">{preview.data!.byType[r.code] ?? 0}</span></li>)}
              </ul>
            </div>
          ) : <Skeleton height={40} />}
        </section>
      </aside>
    </div>
  );
}
