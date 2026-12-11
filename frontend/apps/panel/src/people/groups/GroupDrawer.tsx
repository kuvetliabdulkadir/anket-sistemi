// Grup çekmecesi (oluştur / detay): ad, açıklama, tür (yalnız oluştururken: Statik / Dinamik).
// Statik: kişi seçici; Dinamik: kural kurucu + canlı sayı. Detayda "Kullanıldığı gönderimler" sekmesi (yalnız kendi gönderimleri).
// Kapsam dışındaki üyeler listelenmez, sayıları "+12 kapsam dışı üye" notunda görünür; kaydedince korunur.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, groupsApi, type GroupBody, type GroupMember, type GroupSummary } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button, Drawer, Field, Skeleton } from '@anket/ui';
import { Note, RadioCard } from '../../components/formBits';
import { useToast } from '../../toast';
import { can, useMe } from '../../auth';
import { refreshDirectory, useGroup, useUnitTree } from '../queries';
import { MemberPicker } from './MemberPicker';
import { RuleBuilder } from './RuleBuilder';

const EMPTY: GroupBody = { name: '', description: '', kind: 'static', rules: [], memberIds: [] };

export function GroupDrawer({ id, open, onClose }: { id: string | null; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.grp.${k}`, o ?? {});
  const qc = useQueryClient();
  const toast = useToast();
  const g = useGroup(id);
  // Pasifler de çekiliyor: kuralı sonradan pasife alınmış bir birimi gösteren grupta
  // kutu birimin adını "(pasif)" etiketiyle göstersin. Ağaçta olmasaydı "kapsam dışı"
  // yazardı — yanlış sebep. Yeni kural için pasif birim seçilemiyor (RuleBuilder).
  const tree = useUnitTree(true);
  const [b, setB] = useState<GroupBody>(EMPTY);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [tab, setTab] = useState<'form' | 'used'>('form');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const d = g.data;
  const { data: me } = useMe();

  useEffect(() => {
    if (!open) return;
    setTab('form');
    setErr(null);
    setB(id && d ? { name: d.name, description: d.description, kind: d.kind, rules: d.rules, memberIds: d.memberRows.map((m) => m.id) } : EMPTY);
    setMembers(id && d ? d.memberRows : []);
  }, [open, id, d]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setErr(null);
    try {
      const saved = (await fn()) as GroupSummary | undefined;
      // Dönen grupla liste satırı hemen güncellenir (yenileme gelene kadar eski sayı görünmesin)
      if (saved?.id) qc.setQueryData<GroupSummary[]>(['groups'], (old) => old?.map((x) => (x.id === saved.id ? { ...x, ...saved } : x)));
      refreshDirectory(qc);
      toast(ok);
      onClose();
    } catch (e) {
      const api = e instanceof ApiError ? e : null;
      const code = api?.code ?? '';
      // VALIDATION'da backend alan adı gönderir: koşul "invalid..." ise "koşul gerekli" değil "koşul geçersiz" diyoruz
      const rules = api?.fields?.rules ?? '';
      const key = code === 'GROUP_NAME_TAKEN' ? 'err.nameTaken'
        : code === 'VALIDATION_FAILED' ? 'err.invalid' // Nest DTO sınırları (ad 100, açıklama 500, 10 koşul, 5000 üye)
        : code === 'GROUP_NOT_STATIC' ? 'err.notStatic'
        : code === 'GROUP_VERSION' ? 'err.version'
        : code === 'GROUP_OUT_OF_SCOPE' ? 'err.outOfScope'
        : code === 'VALIDATION' ? (rules.startsWith('invalid') ? 'err.rulesInvalid' : 'err.required')
        : 'err.save';
      setErr(f(key));
    } finally {
      setBusy(false);
    }
  }

  // Yazma yetkisi: yeni grupta izne, var olan grupta sunucunun hesapladığı canEdit'e bakılır.
  // Yetki yoksa form salt okunur açılır (fieldset disabled tüm alanları ve alt düğmeleri kapatır).
  const canEdit = id ? !!d?.canEdit : can(me, 'groups.manage');
  // Surum yalnız duzenlemede gonderilir: kayit bu arada degistiyse sunucu 409 doner
  const body: GroupBody = { ...b, memberIds: members.map((m) => m.id), version: id && d ? d.version : undefined };
  const save = () => run(() => (id ? groupsApi.update(id, body) : groupsApi.create(body)), f(id ? 'toast.updated' : 'toast.created'));
  const ready = tree.data && (!id || d);
  const invalid = !b.name.trim() || (b.kind === 'dynamic' && (!b.rules.length || b.rules.some((r) => !r.value)));

  return (
    <Drawer open={open} width={560} title={id ? d?.name ?? t('loading') : f('create')} onClose={onClose} closeLabel={t('actions.close', { ns: 'common' })}
      footer={ready && tab === 'form' && canEdit ? (
        <>
          {id && d && (
            <Button variant="secondary" disabled={busy} onClick={() => run(() => groupsApi.setActive(id, !d.active), f(d.active ? 'toast.deactivated' : 'toast.activated'))}>
              {f(d.active ? 'deactivate' : 'activate')}
            </Button>
          )}
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>{t('actions.cancel', { ns: 'common' })}</Button>
          <Button loading={busy} disabled={invalid} onClick={save}>{t('people.save')}</Button>
        </>
      ) : undefined}>
      {!ready ? <Skeleton height={300} /> : (
        <>
          {id && (
            <div className="stabs" role="tablist" aria-label={f('tabs')}>
              {(['form', 'used'] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={'stabs__tab' + (tab === k ? ' is-active' : '')} onClick={() => setTab(k)}>{f(`tab.${k}`)}</button>
              ))}
            </div>
          )}
          {err && <Note tone="error">{err}</Note>}
          {d && !d.active && <Note tone="warn">{f('inactiveNote')}</Note>}
          {!canEdit && <Note>{f('readOnly')}</Note>}
          {tab === 'used' && d ? (
            d.usedIn.length ? (
              <ul className="phist">{d.usedIn.map((w) => <li key={w.id}><Link to={`/gonderimler/${w.id}`}>{w.name}</Link>{w.startAt && <span className="muted small">{formatDate(w.startAt)}</span>}</li>)}</ul>
            ) : <p className="muted">{f('notUsed')}</p>
          ) : (
            <fieldset className="ro-fieldset" disabled={!canEdit}>
              <div className="pform">
                <Field label={f('name')} htmlFor="g-name">
                  {/* maxLength: backend sınırı (100) ekranda da uygulanır */}
                  <input id="g-name" className="ui-input" maxLength={100} value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} />
                </Field>
                <Field label={f('description')} htmlFor="g-desc">
                  {/* maxLength: backend sınırı (500) */}
                  <input id="g-desc" className="ui-input" maxLength={500} value={b.description} onChange={(e) => setB({ ...b, description: e.target.value })} />
                </Field>
                {!id && (
                  <div role="radiogroup" aria-label={f('kind')} className="imp-modes">
                    <RadioCard checked={b.kind === 'static'} onSelect={() => setB({ ...b, kind: 'static' })} title={f('kinds.static')} text={f('kinds.staticText')} />
                    <RadioCard checked={b.kind === 'dynamic'} onSelect={() => setB({ ...b, kind: 'dynamic', rules: b.rules.length ? b.rules : [{ field: 'unit', op: 'under', value: '' }] })} title={f('kinds.dynamic')} text={f('kinds.dynamicText')} />
                  </div>
                )}
                {b.kind === 'static' ? <MemberPicker members={members} set={setMembers} /> : <RuleBuilder rules={b.rules} set={(rules) => setB({ ...b, rules })} units={tree.data!.units} groupId={id ?? undefined} />}
                {d && d.outOfScope > 0 && <p className="muted small">{f('outOfScope', { count: d.outOfScope })}</p>}
              </div>
            </fieldset>
          )}
        </>
      )}
    </Drawer>
  );
}
