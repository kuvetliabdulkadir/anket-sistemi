// Genel sekmesi (tasarım 7.8.3): ad, e-posta, portal kimliği (portaldan gelir, salt okunur), durum, son giriş,
// üst yönetici seçici ve admin anahtarı. Admin kendi admin yetkisini kaldıramaz; son admin kaldırılamaz (sunucu da denetler).
import type { ManagerDetail, ManagerListItem } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Field, Switch } from '@anket/ui';
import { Note } from '../../components/formBits';
import { StatusBadge } from '../list/ManagerTable';
import type { ManagerForm } from './useManagerForm';

interface Props {
  d: ManagerDetail;
  f: ManagerForm;
  all: ManagerListItem[];
  adminCount: number;
  error?: string;
}

/** Bu kişinin altındaki herkes (üst olarak seçilemez: döngü olur) */
function below(all: ManagerListItem[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    all.forEach((m) => { if (m.parentId && out.has(m.parentId) && !out.has(m.id)) { out.add(m.id); grew = true; } });
  }
  return out;
}

export function GeneralTab({ d, f, all, adminCount, error }: Props) {
  const { t } = useTranslation('admin');
  const form = f.form!;
  const blocked = below(all, d.id);
  const options = all.filter((m) => m.status === 'active' && !blocked.has(m.id));
  const adminLocked = d.isAdmin && (d.isSelf || adminCount <= 1);

  return (
    <div className="mgr-tab">
      <section className="ui-card detail-card">
        <h2 className="detail-card__title">{t('mgr.gen.identity')}</h2>
        <dl className="kv">
          <div className="kv__row"><dt>{t('mgr.col.name')}</dt><dd>{d.name}</dd></div>
          <div className="kv__row"><dt>{t('mgr.gen.email')}</dt><dd>{d.email || '—'}</dd></div>
          <div className="kv__row"><dt>{t('mgr.col.portal')}</dt><dd className="table__num">{d.portalSub}</dd></div>
          <div className="kv__row"><dt>{t('mgr.col.status')}</dt><dd><StatusBadge status={d.status} /></dd></div>
          <div className="kv__row"><dt>{t('mgr.col.lastLogin')}</dt><dd>{d.lastLoginAt ? formatDateTime(d.lastLoginAt) : t('mgr.never')}</dd></div>
        </dl>
        <p className="muted small detail-card__sub">{t('mgr.gen.fromPortal')}</p>
      </section>

      <section className="ui-card detail-card pform">
        <h2 className="detail-card__title">{t('mgr.gen.hierarchy')}</h2>
        <Field label={t('mgr.col.parent')} htmlFor="mg-parent" error={error}>
          <select id="mg-parent" className="ui-input" value={form.parentId ?? ''} onChange={(e) => f.patch({ parentId: e.target.value || null })}>
            <option value="">{t('mgr.gen.noParent')}</option>
            {options.map((m) => <option key={m.id} value={m.id}>{m.name}{m.isAdmin ? ` (${t('mgr.admin')})` : ''}</option>)}
          </select>
        </Field>
        <Note>{t('mgr.gen.parentNote')}</Note>
      </section>

      <section className="ui-card detail-card pform">
        <h2 className="detail-card__title">{t('mgr.admin')}</h2>
        <Switch checked={form.isAdmin} disabled={adminLocked} onChange={(v) => f.patch({ isAdmin: v })} label={t('mgr.gen.adminSwitch')} hint={t('mgr.gen.adminHint')} />
        {adminLocked && <Note tone="warn">{t(d.isSelf ? 'mgr.gen.selfAdmin' : 'mgr.gen.lastAdmin')}</Note>}
      </section>
    </div>
  );
}
