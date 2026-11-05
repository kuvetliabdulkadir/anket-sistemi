// Yetki paketi penceresi: yeni paket veya özel paketi düzenleme (ad, açıklama, yetkiler).
// Paket değişikliği onu kullanan herkese yansır: kaydetmeden önce "14 yöneticiyi etkiler" onayı istenir.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, packagesApi, type Permission, type PermissionCatalog, type RolePackage } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { Note } from '../../components/formBits';
import { useToast } from '../../toast';
import { PermissionChecklist } from '../PermissionChecklist';
import { refreshManagers } from '../queries';

interface Props {
  open: boolean;
  pkg: RolePackage | null; // null = yeni paket
  catalog: PermissionCatalog;
  onClose: () => void;
}

export function PackageModal({ open, pkg, catalog, onClose }: Props) {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [perms, setPerms] = useState<Permission[]>([]);
  const [err, setErr] = useState<string | undefined>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(pkg?.name ?? '');
    setDesc(pkg?.description ?? '');
    setPerms(pkg?.permissions ?? []);
    setErr(undefined);
    setConfirm(false);
  }, [open, pkg]);

  async function save() {
    // Kullanan varsa önce etki onayı
    if (pkg && pkg.userCount > 0 && !confirm) { setConfirm(true); return; }
    setBusy(true);
    try {
      const body = { name, description: desc, permissions: perms };
      if (pkg) await packagesApi.update(pkg.id, body);
      else await packagesApi.create(body);
      refreshManagers(qc);
      toast(t(pkg ? 'mgr.pkg.toast.saved' : 'mgr.pkg.toast.created', { name: name.trim() }));
      onClose();
    } catch (e) {
      setConfirm(false);
      setErr(e instanceof ApiError && e.fields?.name ? t(`mgr.pkg.err.${e.fields.name}`) : t('mgr.err.save'));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (code: Permission, _s: boolean, next: boolean) => setPerms((p) => (next ? [...p, code] : p.filter((x) => x !== code)));

  return (
    <Modal open={open} title={t(pkg ? 'mgr.pkg.editTitle' : 'mgr.pkg.newTitle')} onClose={onClose} closeLabel={t('mgr.cancel')} width={640}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{t('mgr.cancel')}</Button>
          <Button loading={busy} disabled={!name.trim() || !perms.length} onClick={save}>
            {confirm ? t('mgr.pkg.confirmOk', { count: pkg?.userCount ?? 0 }) : t('mgr.save')}
          </Button>
        </>
      }>
      <div className="pform">
        <Field label={t('mgr.pkg.name')} htmlFor="pk-name" error={err}>
          <input id="pk-name" className="ui-input" value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setErr(undefined); setConfirm(false); }} />
        </Field>
        <Field label={t('mgr.pkg.desc')} htmlFor="pk-desc">
          <input id="pk-desc" className="ui-input" value={desc} maxLength={140} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Note tone="warn">{t('mgr.pkg.sensitiveNote')}</Note>
        <PermissionChecklist catalog={catalog} row={(c) => ({ checked: perms.includes(c) })} onToggle={(c, s, n) => { toggle(c, s, n); setConfirm(false); }} />
        {confirm && <Note tone="warn">{t('mgr.pkg.affects', { count: pkg?.userCount ?? 0 })}</Note>}
      </div>
    </Modal>
  );
}
