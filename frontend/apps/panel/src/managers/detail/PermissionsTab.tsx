// Özellik yetkileri sekmesi (tasarım 7.8.3): yetki paketi seçici + "pakete ek / paketten çıkar" ince ayarı.
// Hassas izin (kilitli) işaretlenince onay penceresi açılır: "Bu izin loglanır" + isteğe bağlı bitiş günü (süreli izin).
// Üst yöneticide olmayan yetki seçilemez; seçili kalmışsa uyarı ile gösterilir (kaydederken sunucu reddeder).
import { Select } from '../../components/Select';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Permission, PermissionCatalog, RolePackage } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { Note } from '../../components/formBits';
import { PermissionChecklist, type PermRow } from '../PermissionChecklist';
import type { ManagerForm } from './useManagerForm';
import { DateInput } from '../../components/DateInput';

interface Props {
  f: ManagerForm;
  catalog: PermissionCatalog;
  packages: RolePackage[];
  errors: Record<string, string>;
}

const today = () => new Date().toISOString().slice(0, 10);

export function PermissionsTab({ f, catalog, packages, errors }: Props) {
  const { t } = useTranslation('admin');
  const form = f.form!;
  const [ask, setAsk] = useState<Permission | null>(null);
  const [until, setUntil] = useState('');

  if (form.isAdmin) return <div className="mgr-tab"><Note>{t('mgr.perm.adminAll')}</Note></div>;

  const lim = f.limit.permissions;
  const row = (code: Permission): PermRow => {
    const checked = f.has(code);
    const lacks = !!lim && !lim.includes(code);
    const end = form.sensitiveUntil[code];
    const note = lacks ? t(checked ? 'mgr.perm.parentLacksOn' : 'mgr.perm.parentLacks')
      : form.extra.includes(code) ? t('mgr.perm.extra')
      : form.removed.includes(code) ? t('mgr.perm.removed')
      : checked && end ? t('mgr.perm.until', { date: formatDate(end) }) : undefined;
    return { checked, disabled: lacks && !checked, note, warn: lacks && checked };
  };

  const onToggle = (code: Permission, sensitive: boolean, next: boolean) => {
    if (next && sensitive) { setUntil(''); setAsk(code); }
    else f.togglePerm(code, next);
  };
  const grant = () => {
    if (ask) f.togglePerm(ask, true, until || null);
    setAsk(null);
  };

  return (
    <div className="mgr-tab">
      <section className="ui-card detail-card pform">
        <Field label={t('mgr.perm.package')} htmlFor="mg-pkg" error={errors.packageId ? t('mgr.err.packageRequired') : undefined}
          hint={<>{t('mgr.perm.packageHint')} <Link to="/yoneticiler/paketler" className="link-btn">{t('mgr.tab.packages')}</Link></>}>
          <Select id="mg-pkg" className="ui-input" value={form.packageId ?? ''} onChange={(e) => f.setPackage(e.target.value)}>
            <option value="">{t('mgr.perm.pickPackage')}</option>
            {packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        {errors.permissions && <Note tone="error">{t('mgr.err.permExceeds')}</Note>}
        <p className="muted small">{t('mgr.perm.legend')}</p>
        <PermissionChecklist catalog={catalog} row={row} onToggle={onToggle} />
      </section>

      <Modal open={!!ask} title={t('mgr.perm.sensitiveTitle')} onClose={() => setAsk(null)} closeLabel={t('mgr.cancel')} width={440}
        footer={<><Button variant="secondary" onClick={() => setAsk(null)}>{t('mgr.cancel')}</Button><Button onClick={grant}>{t('mgr.perm.grant')}</Button></>}>
        <div className="pform">
          <p className="modal-text"><strong>{ask && t(`perm.${ask}`)}</strong></p>
          <Note tone="warn">{t('mgr.perm.sensitiveText')}</Note>
          <Field label={t('mgr.perm.untilLabel')} htmlFor="mg-until" hint={t('mgr.perm.untilHint')}>
            <DateInput id="mg-until" min={today()} value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
