// Yönetici detayı (tasarım 7.8.3, "/yoneticiler/:id?sekme="): Genel · Özellik yetkileri · Gönderim kapsamı · Alt yöneticiler ·
// Anketler (devret) · Etkinlik. Düzenlenen sekmeler tek taslakta tutulur; altta Kaydet / Vazgeç. Geri bağlantısında
// kaydedilmemiş değişiklik varsa kendi onay penceremiz açılır (tarayıcı uyarısı kullanılmaz). Onay bekleyen kişide kaydetmek yetki vermektir.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CircleAlert, ShieldOff, UserCheck, UserMinus, UserX } from 'lucide-react';
import { ApiError, authApi, managersApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useMe } from '../../auth';
import { Note } from '../../components/formBits';
import { PageNote } from '../../components/PageNote';
import { StepUpDialog } from '../../components/StepUpDialog';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { StatusBadge } from '../list/ManagerTable';
import { refreshManagers, useCatalog, useManager, useManagers, usePackages } from '../queries';
import { useManagerActions } from '../useManagerActions';
import { GeneralTab } from './GeneralTab';
import { ActivityTab, ChildrenTab, SurveysTab } from './InfoTabs';
import { PermissionsTab } from './PermissionsTab';
import { ScopeTab } from './ScopeTab';
import { useManagerForm } from './useManagerForm';
import '../../surveys/list/list.css';
import '../../surveys/detail/detail.css';
import '../../dispatches/detail/detail.css';
import '../../people/people.css';
import '../../units/units.css';
import '../managers.css';

const TABS = ['general', 'permissions', 'scope', 'children', 'surveys', 'activity'] as const;
type Tab = (typeof TABS)[number];
/** Hangi alan hatası hangi sekmede */
const FIELD_TAB: Record<string, Tab> = { parentId: 'general', packageId: 'permissions', permissions: 'permissions', units: 'scope', types: 'scope' };

export function ManagerDetailPage() {
  const { t } = useTranslation('admin');
  const { id = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const me = useMe().data;
  const { data: d, isLoading, error, refetch } = useManager(id);
  const catalog = useCatalog().data;
  const packages = usePackages().data ?? [];
  const all = useManagers({ status: 'all' }).data?.items ?? [];
  const f = useManagerForm(d, packages);
  const actions = useManagerActions(me?.id ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fail, setFail] = useState<string | null>(null);
  const [leave, setLeave] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  // Süper yönetici başkasının 2FA'sını sıfırlar (telefon kayboldu): onay → gerekirse kod → istek
  const [sifirla, setSifirla] = useState(false);
  const [kodSor, setKodSor] = useState(false);
  const totpReset = useMutation({
    mutationFn: () => authApi.totpReset(id),
    onSuccess: () => {
      setSifirla(false);
      toast(t('mgr.totpReset.done', { name: d?.name ?? '' }));
      refreshManagers(qc);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'STEPUP_REQUIRED') { setSifirla(false); setKodSor(true); }
      else { setSifirla(false); toast(t('mgr.totpReset.failed')); }
    },
  });
  const reject = useMutation({
    mutationFn: () => managersApi.reject(id),
    onSuccess: () => {
      toast(t('mgr.toast.rejected', { name: d?.name ?? '' }));
      refreshManagers(qc);
      navigate('/yoneticiler/bekleyen');
    },
    onError: () => toast(t('mgr.err.save')),
  });
  const tab: Tab = (TABS as readonly string[]).includes(sp.get('sekme') ?? '') ? (sp.get('sekme') as Tab) : 'general';
  const setTab = (k: Tab) => setSp(k === 'general' ? {} : { sekme: k }, { replace: true });

  useEffect(() => { setErrors({}); setFail(null); }, [id]);

  const save = useMutation({
    mutationFn: () => managersApi.update(id, f.form!),
    onSuccess: () => {
      toast(t(d?.status === 'pending' ? 'mgr.toast.granted' : 'mgr.toast.saved', { name: d?.name ?? '' }));
      setErrors({});
      setFail(null);
      refreshManagers(qc);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) {
        setErrors(e.fields);
        const first = Object.keys(e.fields).map((k) => FIELD_TAB[k]).find(Boolean);
        if (first) setTab(first);
        setFail(t('mgr.err.fields'));
      } else if (e instanceof ApiError && ['VERSION_CONFLICT', 'SELF_ADMIN', 'LAST_ADMIN'].includes(e.code)) setFail(t(`mgr.err.${e.code}`));
      else setFail(t('mgr.err.save'));
    },
  });

  const back = (
    <Link to="/yoneticiler" className="back-link" onClick={(e) => { if (f.dirty) { e.preventDefault(); setLeave(true); } }}>
      <ArrowLeft size={16} aria-hidden="true" />{t('mgr.title')}
    </Link>
  );
  if (isLoading || !catalog) return <>{back}<Skeleton height={36} width={320} /><Skeleton height={280} /></>;
  if (error instanceof ApiError && error.status === 404) return <EmptyState title={t('mgr.notFound')} action={back} />;
  if (error || !d || !f.form) return <ErrorState title={t('mgr.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('mgr.retry')}</Button>} />;

  const errTabs = new Set(Object.keys(errors).map((k) => FIELD_TAB[k]));
  const pending = d.status === 'pending';
  const adminCount = all.filter((m) => m.isAdmin && m.status === 'active').length;

  return (
    <div className="mgr-detail">
      {back}
      <div className="page-head wave-head">
        <div className="wave-head__main">
          <h1 className="page-title">{d.name}</h1>
          <div className="wstatus">
            <StatusBadge status={d.status} />
            <span className="muted small">{d.email || '—'}</span>
          </div>
        </div>
        <div className="wave-head__acts">
          {pending && <Button variant="ghost" icon={UserX} onClick={() => setRejecting(true)}>{t('mgr.pending.reject')}</Button>}
          {d.status === 'active' && !d.isSelf && <Button variant="ghost" icon={UserMinus} onClick={() => actions.askDeactivate(d)}>{t('mgr.row.deactivate')}</Button>}
          {d.status === 'inactive' && <Button variant="secondary" icon={UserCheck} onClick={() => actions.reactivate(d)}>{t('mgr.row.reactivate')}</Button>}
          {me?.isAdmin && !d.isSelf && d.totpEnabled && <Button variant="ghost" icon={ShieldOff} onClick={() => setSifirla(true)}>{t('mgr.totpReset.button')}</Button>}
        </div>
      </div>
      {pending && <PageNote tone="warn" title={t('mgr.pending.bandTitle')}>{t('mgr.pending.band')}</PageNote>}
      {d.status === 'inactive' && <PageNote title={t('mgr.inactiveTitle')}>{t('mgr.inactiveBand')}</PageNote>}

      <div className="stabs" role="tablist" aria-label={t('mgr.detailTabs')}>
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" id={`mtab-${k}`} aria-selected={tab === k} aria-controls="mpanel"
            className={'stabs__tab' + (tab === k ? ' is-active' : '')} onClick={() => setTab(k)}>
            {t(`mgr.dtab.${k}`)}
            {errTabs.has(k) && <CircleAlert size={14} className="mgr-taberr" aria-label={t('mgr.err.tabHas')} />}
          </button>
        ))}
      </div>

      <section id="mpanel" role="tabpanel" aria-labelledby={`mtab-${tab}`} className="mgr-panel">
        {tab === 'general' && <GeneralTab d={d} f={f} all={all} adminCount={adminCount} error={errors.parentId ? t('mgr.err.parentCycle') : undefined} />}
        {tab === 'permissions' && <PermissionsTab f={f} catalog={catalog} packages={packages} errors={errors} />}
        {tab === 'scope' && <ScopeTab f={f} errors={errors} />}
        {tab === 'children' && <ChildrenTab d={d} />}
        {tab === 'surveys' && <SurveysTab d={d} onTransfer={() => actions.askTransfer(d, d.surveys)} />}
        {tab === 'activity' && <ActivityTab id={d.id} />}
      </section>

      {/* Kaydet çubuğu yalnız değişiklik varken (ya da onay bekleyen kişide) görünür */}
      {(f.dirty || pending || fail) && (
      <div className="mgr-savebar" role="region" aria-label={t('mgr.saveBar')}>
        {fail && <Note tone="error">{fail}</Note>}
        <span className="mgr-savebar__text">
          <span className={'mgr-savebar__dot' + (f.dirty ? ' is-dirty' : '')} aria-hidden="true" />
          {f.dirty ? t('mgr.unsaved') : t('mgr.pending.saveHint')}
        </span>
        <span className="spacer" />
        <Button variant="secondary" disabled={!f.dirty || save.isPending} onClick={() => { f.reset(); setErrors({}); setFail(null); }}>{t('mgr.discard')}</Button>
        <Button loading={save.isPending} disabled={!f.dirty && !pending} onClick={() => save.mutate()}>{t(pending ? 'mgr.pending.saveGrant' : 'mgr.save')}</Button>
      </div>
      )}

      {actions.dialogs}
      <ConfirmDialog open={rejecting} title={t('mgr.pending.rejectTitle')} text={t('mgr.pending.rejectText', { name: d.name })} okLabel={t('mgr.pending.reject')} danger
        busy={reject.isPending} onClose={() => setRejecting(false)} onOk={() => reject.mutate()} />
      <ConfirmDialog open={sifirla} title={t('mgr.totpReset.title')} text={t('mgr.totpReset.text', { name: d.name })} okLabel={t('mgr.totpReset.ok')} danger
        busy={totpReset.isPending} onClose={() => setSifirla(false)} onOk={() => totpReset.mutate()} />
      <StepUpDialog open={kodSor} askReason={false} onClose={() => setKodSor(false)} onDone={() => { setKodSor(false); totpReset.mutate(); }} />
      <ConfirmDialog open={leave} title={t('mgr.leave.title')} text={t('mgr.leave.text')} okLabel={t('mgr.leave.ok')} danger busy={false}
        onClose={() => setLeave(false)} onOk={() => { setLeave(false); f.reset(); navigate('/yoneticiler'); }} />
    </div>
  );
}
