// Birimler ve Bayiler (tasarım 7.7, "/birimler"): solda ağaç, sağda seçili birimin detayı. Telefonda ağaç tam ekran,
// birime dokununca detay ayrı ekran ("← Ağaç"). Yetkisi olmayan yönetici kapsamındaki ağacı salt okunur görür.
//
// Dosya haritası (units/):
//   UnitsPage.tsx       bu sayfa: seçim, pencereler, pasife alma
//   UnitTabs.tsx        sekmeler (Birimler · İçe aktarmalar)
//   UnitTreePanel.tsx   ağaç (arama, aç/kapa, sürükle-bırak) + tür ikonları
//   UnitDetailPanel.tsx detay (bilgiler, alt birimler, geçmiş, eylemler)
//   UnitForm.tsx        ekle / düzenle çekmecesi       MoveDialog.tsx  taşıma onayı
//   TypesModal.tsx      birim türleri                  units.css       stiller
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Building2, FileUp, Plus, Shapes } from 'lucide-react';
import { ApiError, unitsApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { refreshDirectory, useUnitTree } from '../people/queries';
import { ConfirmDialog } from '../surveys/list/ActionDialogs';
import { useToast } from '../toast';
import { MoveDialog } from './MoveDialog';
import { TypesModal } from './TypesModal';
import { UnitDetailPanel } from './UnitDetailPanel';
import { UnitForm } from './UnitForm';
import { UnitTabs } from './UnitTabs';
import { UnitTreePanel } from './UnitTreePanel';
import '../dispatches/wizard/wizard.css';
import '../surveys/list/list.css';
import '../people/people.css';
import './units.css';

export function UnitsPage({ canImport, canSeePeople }: { canImport: boolean; canSeePeople: boolean }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const wide = useMediaQuery('(min-width: 900px)');
  const [showInactive, setShowInactive] = useState(false);
  const { data: tree, isLoading, isError, refetch } = useUnitTree(showInactive);
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<{ editId: string | null; parentId: string | null } | null>(null);
  const [move, setMove] = useState<{ id: string; target: string } | null>(null);
  const [types, setTypes] = useState(false);
  const [deact, setDeact] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Masaüstünde ilk açılışta kök birim seçili gelir
  useEffect(() => {
    if (wide && !selected && tree?.units.length) setSelected(tree.units.find((u) => !u.parentId)?.id ?? null);
  }, [wide, selected, tree]);

  const done = (msg: string) => {
    refreshDirectory(qc);
    toast(msg);
  };

  async function toggle(id: string, active: boolean) {
    if (!active) {
      // Aktif kişisi veya alt birimi olan birim pasife alınamaz: önce sebebi söylenir (sunucu da reddeder)
      const u = tree!.units.find((x) => x.id === id)!;
      const kids = tree!.units.filter((x) => x.parentId === id && x.active).length;
      if (u.total > 0 || kids > 0) return toast(t('units.notEmptyCount', { people: u.total, children: kids }));
      return setDeact(id);
    }
    // Aktifleştirme: üstü pasif olan birim açılamaz (açılsa ağaçta köksüz görünürdü)
    try {
      await unitsApi.reactivate(id);
      done(t('units.toast.activated'));
    } catch (e) {
      const kod = e instanceof ApiError ? e.code : '';
      toast(kod === 'UNIT_PARENT_PASSIVE' ? t('units.parentPassive') : t('units.toast.error'));
    }
  }

  async function deactivate() {
    setBusy(true);
    try {
      await unitsApi.deactivate(deact!);
      done(t('units.toast.deactivated'));
    } catch (e) {
      const ex = e instanceof ApiError ? e : null;
      // Kök birim ayrı bir sebeple reddedilir; ikisi de 409 döner
      const metin =
        ex?.code === 'UNIT_NOT_EMPTY' ? 'units.notEmpty'
        : ex?.code === 'UNIT_ROOT' ? 'units.rootPassive'
        : 'units.toast.error';
      toast(t(metin));
    } finally {
      setBusy(false);
      setDeact(null);
    }
  }

  if (isLoading) return <><h1 className="page-title">{t('menu.units')}</h1><Skeleton height={420} /></>;
  if (isError || !tree) return <ErrorState title={t('units.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;
  const canManage = tree.canManage;
  const unit = (id: string) => tree.units.find((u) => u.id === id) ?? null;
  // Boş ekran yalnız hiç birim yokken; tek kök varsa ağaç gösterilir
  const onlyRoot = tree.units.length === 0;

  const detail = selected && unit(selected) && (
    <UnitDetailPanel id={selected} units={tree.units} types={tree.types} canManage={canManage} canSeePeople={canSeePeople} onSelect={setSelected}
      onEdit={() => setForm({ editId: selected, parentId: null })} onAddChild={() => setForm({ editId: null, parentId: selected })}
      onMove={() => setMove({ id: selected, target: unit(selected)!.parentId ?? '' })} onToggle={(a) => toggle(selected, a)}
      onBack={wide ? undefined : () => setSelected(null)} />
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.units')}</h1>
        {(canManage || canImport) && (
          <div className="page-head__acts">
            {/* Excel ile birim aktarma: ağacı değiştirdiği için düğmesi bu sayfada duruyor */}
            {canImport && (
              <Link to="/birimler/ice-aktar" className="ui-btn ui-btn--secondary ui-btn--md">
                <FileUp size={16} aria-hidden="true" />{t('units.imp.btn')}
              </Link>
            )}
            {canManage && tree.canManageTypes && <Button variant="secondary" icon={Shapes} onClick={() => setTypes(true)}>{t('units.typesBtn')}</Button>}
            {/* Yalnız kök birim varken ekleme düğmesi boş ekranda görünür */}
            {canManage && !onlyRoot && <Button icon={Plus} onClick={() => setForm({ editId: null, parentId: selected })}>{t('units.add')}</Button>}
          </div>
        )}
      </div>
      {/* Sekme şeridi yalnız aktarma izni olana çizilir: izinsizde tek sekme kalırdı */}
      {canImport && <UnitTabs />}
      {!canManage && <p className="muted small">{t('units.readOnly')}</p>}
      {onlyRoot ? (
        <EmptyState icon={Building2} title={t('units.emptyTitle')} text={t('units.emptyText')}
          action={canManage ? <Button onClick={() => setForm({ editId: null, parentId: tree.units[0]?.id ?? null })}>{t('units.add')}</Button> : undefined} />
      ) : (
        <div className="ulayout">
          {(wide || !selected) && (
            <UnitTreePanel units={tree.units} types={tree.types} selected={selected} onSelect={setSelected} showInactive={showInactive}
              onShowInactive={setShowInactive} canMove={canManage} onMove={(id, target) => setMove({ id, target })} />
          )}
          {(wide || selected) && detail}
        </div>
      )}
      <UnitForm open={!!form} editId={form?.editId ?? null} parentId={form?.parentId ?? null} tree={tree} onClose={() => setForm(null)}
        onSaved={(id) => { setForm(null); setSelected(id); done(t(form?.editId ? 'units.toast.updated' : 'units.toast.created')); }} />
      <MoveDialog unit={move ? unit(move.id) : null} target={move?.target ?? ''} units={tree.units} onClose={() => setMove(null)}
        onMoved={() => { setMove(null); done(t('units.toast.moved')); }} />
      {types && <TypesModal types={tree.types} onClose={() => setTypes(false)} />}
      <ConfirmDialog open={!!deact} danger busy={busy} title={t('units.deactTitle')} text={t('units.deactText')} okLabel={t('units.deactivate')}
        onClose={() => setDeact(null)} onOk={deactivate} />
    </>
  );
}
