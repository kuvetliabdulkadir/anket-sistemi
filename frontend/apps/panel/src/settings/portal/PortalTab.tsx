// Portal entegrasyonu sekmesi (tasarım 7.9-6): durum (son başarılı HMAC girişi, son 24 saatteki hatalar), gizli anahtar
// (yeni üret → eski + yeni birlikte geçerli; eskiyi kaldır), gömme izinleri (frame-ancestors), portal adresi, test aracı/doküman.
// Gizli anahtar yalnız üretildiği an bir kez gösterilir.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, FileDown, KeyRound, Plus, X } from 'lucide-react';
import { settingsApi, type PortalSettings } from '@anket/api';
import { formatDate, formatRelative, useTranslation } from '@anket/i18n';
import { Badge, Button, Field, Modal, Switch } from '@anket/ui';
import { Note } from '../../components/formBits';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';
import { portalDoc } from './portalDoc';

const KEY = ['settings', 'portal'] as const;
type Embed = Pick<PortalSettings, 'enabled' | 'portalUrl' | 'frameAncestors'>;

function StatusCard({ p }: { p?: PortalSettings }) {
  const { t } = useTranslation('admin');
  return (
    <SettingsCard title={t('set.portal.status')} loading={!p}>
      {p && (
        <dl className="setstat">
          <div><dt>{t('set.portal.lastLogin')}</dt><dd>{p.lastLoginAt ? formatRelative(p.lastLoginAt) : '—'}</dd></div>
          <div><dt>{t('set.portal.expired')}</dt><dd className="table__num">{p.errors24h.expired}</dd></div>
          <div><dt>{t('set.portal.badSig')}</dt><dd className={'table__num' + (p.errors24h.badSignature ? ' is-warn' : '')}>{p.errors24h.badSignature}</dd></div>
          <div><dt>{t('set.portal.replay')}</dt><dd className="table__num">{p.errors24h.replay}</dd></div>
        </dl>
      )}
      <p className="muted small">{t('set.portal.statusNote')}</p>
    </SettingsCard>
  );
}

function KeysCard({ p }: { p?: PortalSettings }) {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const [secret, setSecret] = useState<string | null>(null);
  const [askRemove, setAskRemove] = useState(false);
  const rotate = useMutation({
    mutationFn: settingsApi.rotatePortalKey,
    onSuccess: (r) => { qc.setQueryData(KEY, r.settings); setSecret(r.secret); },
    onError: () => toast(t('set.err.save')),
  });
  const remove = useMutation({
    mutationFn: settingsApi.removeOldPortalKey,
    onSuccess: (s) => { qc.setQueryData(KEY, s); setAskRemove(false); toast(t('set.portal.removed')); },
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(secret ?? ''); toast(t('set.portal.copied')); } catch { toast(t('set.portal.copyFail')); }
  };
  const hasOld = !!p?.keys.some((k) => k.role === 'previous');

  return (
    <SettingsCard title={t('set.portal.keys')} desc={t('set.portal.keysDesc')} loading={!p}
      aside={<Button size="sm" variant="secondary" icon={KeyRound} loading={rotate.isPending} onClick={() => rotate.mutate()}>{t('set.portal.rotate')}</Button>}>
      {p && (
        <>
          <ul className="setkeys">
            {p.keys.map((k) => (
              <li key={k.id}>
                <span className="table__num">•••• {k.last4}</span>
                <Badge tone={k.role === 'current' ? 'success' : 'warning'}>{t(`set.portal.role.${k.role}`)}</Badge>
                <span className="muted small">{t('set.portal.created', { date: formatDate(k.createdAt) })}</span>
              </li>
            ))}
          </ul>
          {hasOld && (
            <Note tone="warn">
              {t('set.portal.oldNote')} <button type="button" className="link-btn" onClick={() => setAskRemove(true)}>{t('set.portal.removeOld')}</button>
            </Note>
          )}
        </>
      )}
      <Modal open={!!secret} title={t('set.portal.newKey')} onClose={() => setSecret(null)} closeLabel={t('set.close')} width={520}
        footer={<Button onClick={() => setSecret(null)}>{t('set.portal.done')}</Button>}>
        <div className="pform">
          <Note tone="warn">{t('set.portal.onceNote')}</Note>
          <div className="setsecretbox">
            <code>{secret}</code>
            <Button size="sm" variant="secondary" icon={Copy} onClick={copy}>{t('set.portal.copy')}</Button>
          </div>
          <p className="muted small">{t('set.portal.newKeyNext')}</p>
        </div>
      </Modal>
      <ConfirmDialog open={askRemove} title={t('set.portal.removeTitle')} text={t('set.portal.removeText')} okLabel={t('set.portal.removeOld')} danger
        busy={remove.isPending} onClose={() => setAskRemove(false)} onOk={() => remove.mutate()} />
    </SettingsCard>
  );
}

function EmbedCard() {
  const { t } = useTranslation('admin');
  const f = useSettingForm<PortalSettings>({
    queryKey: KEY, load: settingsApi.portal,
    save: (d) => settingsApi.savePortal({ enabled: d.enabled, portalUrl: d.portalUrl, frameAncestors: d.frameAncestors }),
    fields: ['enabled', 'portalUrl', 'frameAncestors'] satisfies (keyof Embed)[],
  });
  const [add, setAdd] = useState('');
  const d = f.draft;
  const err = (k: string) => (f.errors[k] ? t(`set.portal.err.${f.errors[k]}`) : undefined);
  const push = () => { if (add.trim()) { f.set({ frameAncestors: [...(d?.frameAncestors ?? []), add.trim()] }); setAdd(''); } };

  return (
    <SettingsCard title={t('set.portal.embed')} desc={t('set.portal.embedDesc')} loading={!d} form={f}>
      {d && (
        <div className="pform">
          <Switch checked={d.enabled} onChange={(v) => f.set({ enabled: v })} label={t('set.portal.enabled')} hint={t('set.portal.enabledHint')} />
          {!d.enabled && <Note tone="warn">{t('set.portal.disabledNote')}</Note>}
          <Field label={t('set.portal.url')} htmlFor="sp-url" hint={t('set.portal.urlHint')} error={err('portalUrl')}>
            <input id="sp-url" className="ui-input" value={d.portalUrl} placeholder="https://" onChange={(e) => f.set({ portalUrl: e.target.value })} />
          </Field>
          <Field label={t('set.portal.frames')} htmlFor="sp-add" hint={t('set.portal.framesHint')} error={err('frameAncestors')}>
            <ul className="setchips">
              {d.frameAncestors.map((x) => (
                <li key={x}>
                  <span>{x}</span>
                  <button type="button" className="icon-btn icon-btn--sm" aria-label={t('set.portal.removeFrame', { url: x })}
                    onClick={() => f.set({ frameAncestors: d.frameAncestors.filter((y) => y !== x) })}><X size={14} /></button>
                </li>
              ))}
            </ul>
            <div className="setadd">
              <input id="sp-add" className="ui-input" value={add} placeholder="https://portal.ornek.com" onChange={(e) => setAdd(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); push(); } }} />
              <Button variant="secondary" size="sm" icon={Plus} disabled={!add.trim()} onClick={push}>{t('set.portal.addFrame')}</Button>
            </div>
          </Field>
        </div>
      )}
    </SettingsCard>
  );
}

function DocsCard() {
  const { t } = useTranslation('admin');
  const download = () => {
    const url = URL.createObjectURL(new Blob([portalDoc()], { type: 'text/markdown;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'portal-hmac-giris.md' });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <SettingsCard title={t('set.portal.docs')} desc={t('set.portal.docsDesc')}>
      <div className="setbtns">
        <Button variant="secondary" icon={FileDown} onClick={download}>{t('set.portal.docDownload')}</Button>
        <a className="ui-btn ui-btn--ghost ui-btn--md" href="/tanitim/portal" target="_blank" rel="noopener noreferrer">
          <ExternalLink size={16} aria-hidden="true" />{t('set.portal.testTool')}
        </a>
      </div>
    </SettingsCard>
  );
}

export function PortalTab() {
  const p = useQuery({ queryKey: KEY, queryFn: settingsApi.portal }).data;
  return (
    <>
      <StatusCard p={p} />
      <KeysCard p={p} />
      <EmbedCard />
      <DocsCard />
    </>
  );
}

