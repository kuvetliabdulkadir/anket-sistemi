// Kişi çekmecesi (sağdan 480px; ekle/düzenle): Bilgiler · Geçmiş. Kaydetmeden önce bütünlük kontrolü (7.6.4):
//   kesin çakışma (telefon, sicil/cari) → engel + çakışan kayıt; aynı kişi pasif → "aktifleştirilsin mi?";
//   olası tekrar → "Bu kişi zaten var mı?"; ad+telefon birlikte değişirse engel; yalnız ad değişirse gerekçe istenir.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, peopleApi, type BlockChannel, type DuplicateCheck, type PersonBody, type PersonDetail } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Drawer, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { pqk, refreshDirectory, useGroups, usePerson, useUnitTree } from '../queries';
import { DuplicateDialog } from './DuplicateDialog';
import { HistoryList } from './HistoryList';
import { PersonForm } from './PersonForm';

const EMPTY: PersonBody = { type: 'employee', firstName: '', lastName: '', phone: '', email: '', externalRef: '', unitId: '', smsOk: true, whatsappOk: true, emailOk: true, groupIds: [] };

const toBody = (p: PersonDetail): PersonBody => ({
  type: p.type, roles: p.roles, firstName: p.firstName, lastName: p.lastName, phone: '', email: p.email ?? '', externalRef: p.externalRef ?? '',
  unitId: p.unitId, smsOk: p.smsOk, whatsappOk: p.whatsappOk, emailOk: p.emailOk, groupIds: p.groupIds, version: p.version,
});

interface Props {
  id: string | null; // null = yeni kişi
  open: boolean;
  startTab?: 'form' | 'history';
  onClose: () => void;
}

export function PersonDrawer({ id, open, startTab = 'form', onClose }: Props) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const person = usePerson(id);
  const tree = useUnitTree();
  const groups = useGroups();
  const [tab, setTab] = useState(startTab);
  const [b, setB] = useState<PersonBody>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof PersonBody, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [dup, setDup] = useState<DuplicateCheck | null>(null);
  const [needReason, setNeedReason] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unblocking, setUnblocking] = useState<BlockChannel | null>(null);
  const [kaldirilan, setKaldirilan] = useState<BlockChannel[]>([]);
  const p = person.data;

  /**
   * Engeli kaldır. Kişi verisi yerinde değiştirilmez (form sıfırlanırdı): kaldırılan engel burada
   * gizlenir, kart bir sonraki açılışta sunucudan yeniden okunur.
   */
  const unblock = async (channel: BlockChannel) => {
    if (!id) return;
    setUnblocking(channel);
    try {
      await peopleApi.unblock(id, channel);
      setKaldirilan((x) => [...x, channel]);
      await qc.invalidateQueries({ queryKey: pqk.person(id), refetchType: 'none' });
      toast(t('people.form.block.removed'));
    } catch {
      setProblem(t('people.err.save'));
    } finally {
      setUnblocking(null);
    }
  };
  const locked = !!p?.locked;

  // Açılınca formu doldur; telefon düzenlemede boş başlar (maskeli; boş bırakılırsa sunucu mevcut numarayı korur)
  useEffect(() => {
    if (!open) return;
    setTab(startTab);
    setErrors({});
    setProblem(null);
    setNeedReason(false);
    setKaldirilan([]);
    setB(id ? (p ? toBody(p) : EMPTY) : EMPTY);
  }, [open, id, p, startTab]);

  const set = (patch: Partial<PersonBody>) => setB((x) => ({ ...x, ...patch }));
  const done = (msg: string) => {
    refreshDirectory(qc);
    toast(msg);
    onClose();
  };

  async function save(extra: Partial<PersonBody> = {}) {
    const e: typeof errors = {};
    if (!locked) {
      if (!b.firstName.trim()) e.firstName = t('people.err.required');
      if (!b.lastName.trim()) e.lastName = t('people.err.required');
      if (!id && !b.phone.trim()) e.phone = t('people.err.phoneRequired');
      if (!b.unitId) e.unitId = t('people.err.unitRequired');
    }
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const full = { ...b, ...extra };
      if (!locked) {
        const c = await peopleApi.checkDuplicates(full, id ?? undefined);
        if (c.phoneInvalid) return setErrors({ phone: t('people.err.phoneInvalid') });
        if (c.conflicts.length) {
          const x = c.conflicts[0];
          return setProblem(t(`people.err.conflict.${x.field}`, { name: x.person.name ? `${x.person.name} — ${x.person.unit}` : t('people.err.outOfScope') }));
        }
        if (c.identity === 'blocked') return setProblem(t('people.err.identity'));
        if (c.identity === 'typeChange') return setProblem(t('people.err.typeChange'));
        if (c.identity === 'reasonRequired') {
          setNeedReason(true);
          return setErrors({ reason: t('people.err.reason') });
        }
        if (c.inactive) return setDup({ ...c, similar: [] });
        if (!id && c.similar.length && !full.reason && !full.mergeInto) return setDup(c);
      }
      if (id) await peopleApi.update(id, full);
      else await peopleApi.create(full);
      done(t(id ? 'people.toast.updated' : full.mergeInto ? 'people.toast.merged' : 'people.toast.created'));
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      // Kişi türü kapsamı: yönetici yalnız izinli türdeki rolleri ekleyip çıkarabilir
      const rolKapsam = err instanceof ApiError && code === 'VALIDATION' && err.fields?.roles === 'scope';
      setProblem(t(rolKapsam ? 'people.err.rolesScope' : code === 'PERSON_VERSION' ? 'people.err.version' : code === 'PERSON_CONFLICT' ? 'people.err.conflictGeneric' : 'people.err.save'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive() {
    if (!id || !p) return;
    setBusy(true);
    try {
      await (p.active ? peopleApi.deactivate(id) : peopleApi.reactivate(id));
      setConfirm(false);
      done(t(p.active ? 'people.toast.deactivated' : 'people.toast.reactivated'));
    } catch (err) {
      setConfirm(false);
      setProblem(t(err instanceof ApiError && err.code === 'PERSON_LOCKED_SOURCE' ? 'people.err.lockedSource' : err instanceof ApiError && err.code === 'PERSON_CONFLICT' ? 'people.err.reactivateConflict' : 'people.err.save'));
    } finally {
      setBusy(false);
    }
  }

  const ready = (!id || p) && tree.data && groups.data;
  const title = id ? (p ? `${p.firstName} ${p.lastName}` : t('loading')) : t('people.add');
  return (
    <Drawer open={open} title={title} onClose={onClose} closeLabel={t('actions.close', { ns: 'common' })}
      footer={tab === 'form' && ready ? (
        <>
          {id && p && !locked && (
            <Button variant={p.active ? 'danger' : 'secondary'} onClick={() => (p.active ? setConfirm(true) : toggleActive())} disabled={busy}>
              {t(p.active ? 'people.deactivate' : 'people.reactivate')}
            </Button>
          )}
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>{t('actions.cancel', { ns: 'common' })}</Button>
          <Button loading={busy} onClick={() => save()}>{t('people.save')}</Button>
        </>
      ) : undefined}>
      {id && (
        <div className="stabs" role="tablist" aria-label={t('people.drawerTabs')}>
          {(['form', 'history'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={'stabs__tab' + (tab === k ? ' is-active' : '')} onClick={() => setTab(k)}>
              {t(`people.dtab.${k}`)}
            </button>
          ))}
        </div>
      )}
      {!ready ? <Skeleton height={320} /> : tab === 'history' && id ? <HistoryList id={id} /> : (
        <>
          {p && !p.active && <Note tone="warn">{t('people.inactiveNote')}</Note>}
          {problem && <Note tone="error">{problem}</Note>}
          <PersonForm b={b} set={set} tree={tree.data!} groups={groups.data!} locked={locked} errors={errors} needReason={needReason}
            blocks={p?.blocks.filter((k) => !kaldirilan.includes(k.channel))} onUnblock={id ? unblock : undefined} unblocking={unblocking} />
          {id && p?.phoneMasked && !locked && <p className="muted small">{t('people.form.phoneKeep', { phone: p.phoneMasked })}</p>}
        </>
      )}

      {dup && (dup.inactive ? (
        <ConfirmDialog open title={t('people.dup.inactiveTitle')} text={t('people.dup.inactiveText', { name: dup.inactive.name })} okLabel={t('people.reactivate')} busy={busy}
          onClose={() => setDup(null)} onOk={async () => { await peopleApi.reactivate(dup.inactive!.id); setDup(null); done(t('people.toast.reactivated')); }} />
      ) : (
        <DuplicateDialog busy={busy} similar={dup.similar} onClose={() => setDup(null)}
          entered={{ name: `${dup.normalized.firstName} ${dup.normalized.lastName}`, unit: tree.data?.units.find((u) => u.id === b.unitId)?.name ?? '', phoneLast4: dup.normalized.phone?.slice(-4) ?? null }}
          onMerge={(mergeInto) => { setDup(null); save({ mergeInto }); }}
          onNew={(reason) => { setDup(null); save({ reason }); }} />
      ))}
      <ConfirmDialog open={confirm} title={t('people.confirmDeactivate')} text={t('people.confirmDeactivateText')} okLabel={t('people.deactivate')} danger busy={busy}
        onClose={() => setConfirm(false)} onOk={toggleActive} />
    </Drawer>
  );
}
