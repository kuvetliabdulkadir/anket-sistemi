// Kişi kaynağı: şirket sistemindeki kişi/birim listesinin adresi, alan eşlemesi ve senkron ayarı.
// İki kart: ayarlar (Kaydet'li) ve "dene / senkronla" eylemleri. Eylemler kayıtlı ayarlarla çalışır,
// bu yüzden kaydedilmemiş değişiklik varken kapalıdır. API anahtarı geri okunmaz (kayıtlı ••••1234).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Play, PlugZap } from 'lucide-react';
import {
  ApiError, peopleSourceApi, personRolesApi, unitsApi,
  type PeopleSourceFields, type PeopleSourceRunResult, type PeopleSourceTest, type PeopleSourceUnitFields, type PeopleSourceView, type SyncInterval,
} from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button, Field, Switch } from '@anket/ui';
import { Select } from '../../components/Select';
import { Note } from '../../components/formBits';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';
import { PeopleSourceRuns } from './PeopleSourceRuns';

type Form = PeopleSourceView & { secret: string };
export const PEOPLE_SOURCE_KEY = ['settings', 'people-source'] as const;
const INTERVALS: SyncInterval[] = [0, 15, 60, 360, 1440];
const PERSON_FIELDS: (keyof PeopleSourceFields)[] = ['firstName', 'lastName', 'phone', 'externalRef', 'unit', 'email', 'type'];
const REQUIRED: (keyof PeopleSourceFields)[] = ['firstName', 'phone', 'unit'];
const UNIT_FIELDS: (keyof PeopleSourceUnitFields)[] = ['code', 'name', 'parent', 'type'];
const STATUS_TONE = { ok: 'success', blocked: 'warning', failed: 'error' } as const;

/* ---------- Ayarlar kartı ---------- */
function SettingsForm({ f }: { f: ReturnType<typeof useSettingForm<Form>> }) {
  const { t } = useTranslation('admin');
  const roles = useQuery({ queryKey: ['person-roles'], queryFn: personRolesApi.list });
  const unitTypes = useQuery({ queryKey: ['units', 'tree'], queryFn: () => unitsApi.tree() });
  const [editSecret, setEditSecret] = useState(false);
  const d = f.draft;
  const err = (k: string) => {
    const c = f.errors[k];
    return c ? t(`set.src.pe.err.${['required', 'format', 'range'].includes(c) ? c : 'format'}`) : undefined;
  };
  // Adres değişince sunucu anahtarı yeniden ister: kutu açılır
  const secretOpen = !!d && (editSecret || !d.secretSet || !!f.errors.secret);
  const roleOpts = (roles.data ?? []).filter((r) => r.status === 'active');

  return (
    <SettingsCard title={t('set.src.pe.connTitle')} desc={t('set.src.pe.connDesc')} loading={!d} form={{ ...f, reset: () => { f.reset(); setEditSecret(false); } }}>
      {d && (
        <div className="pform">
          <Switch checked={d.enabled} onChange={(v) => f.set({ enabled: v })} label={t('set.src.pe.enabled')} />
          <Field label={t('set.src.pe.baseUrl')} hint={t('set.src.pe.baseUrlHint')} htmlFor="ps-url" error={err('baseUrl')}>
            <input id="ps-url" className="ui-input" value={d.baseUrl} placeholder="https://" autoComplete="off" onChange={(e) => f.set({ baseUrl: e.target.value })} />
          </Field>
          <Field label={t('set.src.pe.secret')} htmlFor="ps-secret" hint={secretOpen && d.secretSet ? t('set.src.pe.secretHint') : undefined} error={err('secret')}>
            {secretOpen ? (
              <input id="ps-secret" className="ui-input" type="password" value={d.secret} autoComplete="new-password" onChange={(e) => f.set({ secret: e.target.value })} />
            ) : (
              <div className="setsecret">
                <span className="table__num">{t('set.src.pe.secretSet', { last4: d.secretLast4 ?? '' })}</span>
                <Button variant="secondary" size="sm" icon={KeyRound} onClick={() => setEditSecret(true)}>{t('set.src.pe.secretChange')}</Button>
              </div>
            )}
          </Field>
          <div className="pform__row">
            <Field label={t('set.src.pe.peoplePath')} htmlFor="ps-pp" error={err('peoplePath')}>
              <input id="ps-pp" className="ui-input" value={d.peoplePath} placeholder="/people" onChange={(e) => f.set({ peoplePath: e.target.value })} />
            </Field>
            <Field label={t('set.src.pe.unitsPath')} hint={t('set.src.pe.unitsPathHint')} htmlFor="ps-up" error={err('unitsPath')}>
              <input id="ps-up" className="ui-input" value={d.unitsPath} placeholder="/units" onChange={(e) => f.set({ unitsPath: e.target.value })} />
            </Field>
          </div>

          <fieldset className="pform__groups">
            <legend>{t('set.src.pe.mapPeople')}</legend>
            <p className="muted small">{t('set.src.pe.mapPeopleHint')}</p>
            <div className="evmap">
              {PERSON_FIELDS.map((k) => (
                <Field key={k} label={t(`set.src.pe.f.${k}`) + (REQUIRED.includes(k) ? ' *' : '')} htmlFor={`ps-f-${k}`} error={err(`fields.${k}`)}>
                  <input id={`ps-f-${k}`} className="ui-input" value={d.fields[k]} autoComplete="off" onChange={(e) => f.set({ fields: { ...d.fields, [k]: e.target.value } })} />
                </Field>
              ))}
              <Field label={t('set.src.pe.defaultType')} htmlFor="ps-dt">
                <Select id="ps-dt" className="ui-input" value={d.defaultType} onChange={(e) => f.set({ defaultType: e.target.value })}>
                  {roleOpts.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                </Select>
              </Field>
            </div>
          </fieldset>

          <fieldset className="pform__groups">
            <legend>{t('set.src.pe.mapUnits')}</legend>
            <div className="evmap">
              {UNIT_FIELDS.map((k) => (
                <Field key={k} label={t(`set.src.pe.u.${k}`)} htmlFor={`ps-u-${k}`}>
                  <input id={`ps-u-${k}`} className="ui-input" value={d.unitFields[k]} autoComplete="off" onChange={(e) => f.set({ unitFields: { ...d.unitFields, [k]: e.target.value } })} />
                </Field>
              ))}
              <Field label={t('set.src.pe.defaultUnitType')} htmlFor="ps-dut">
                <Select id="ps-dut" className="ui-input" value={d.defaultUnitType} onChange={(e) => f.set({ defaultUnitType: e.target.value })}>
                  <option value="">{t('set.src.pe.noneSelected')}</option>
                  {(unitTypes.data?.types ?? []).map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
                </Select>
              </Field>
            </div>
          </fieldset>

          <fieldset className="pform__groups">
            <legend>{t('set.src.pe.syncTitle')}</legend>
            <Field label={t('set.src.pe.interval')} htmlFor="ps-int" error={err('intervalMinutes')}>
              <Select id="ps-int" className="ui-input" value={String(d.intervalMinutes)} onChange={(e) => f.set({ intervalMinutes: Number(e.target.value) as SyncInterval })}>
                {INTERVALS.map((m) => <option key={m} value={m}>{t(`set.src.pe.interval${m}`)}</option>)}
              </Select>
            </Field>
            <Switch checked={d.deactivateMissing} onChange={(v) => f.set({ deactivateMissing: v })} label={t('set.src.pe.deactivate')} hint={t('set.src.pe.deactivateHint')} />
          </fieldset>
        </div>
      )}
    </SettingsCard>
  );
}

/* ---------- Dene / senkronla kartı ---------- */
function RunCard({ view, dirty }: { view: PeopleSourceView | undefined; dirty: boolean }) {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const [test, setTest] = useState<PeopleSourceTest | null>(null);
  const [res, setRes] = useState<PeopleSourceRunResult | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const fail = (e: unknown) => {
    const c = e instanceof ApiError ? e.code : '';
    setMsg(t(c === 'SYNC_RUNNING' ? 'set.src.pe.errRunning' : c === 'SYNC_NOT_BLOCKED' ? 'set.src.pe.errNotBlocked' : 'set.src.pe.errGeneric'));
  };
  // Senkron bitince durum satırı ve geçmiş tablosu yenilenir
  const done = (r: PeopleSourceRunResult) => {
    setRes(r); setMsg(null);
    qc.invalidateQueries({ queryKey: PEOPLE_SOURCE_KEY });
  };
  const testM = useMutation({ mutationFn: peopleSourceApi.test, onSuccess: (r) => { setTest(r); setMsg(null); }, onError: fail });
  const runM = useMutation({ mutationFn: peopleSourceApi.run, onSuccess: (r) => { setTest(null); done(r); }, onError: fail });
  const confirmM = useMutation({
    mutationFn: (id: string) => peopleSourceApi.confirm(id),
    onSuccess: done,
    onError: fail,
  });

  if (!view) return null;
  // Eylemler kayıtlı ayarla çalışır
  const lock = dirty || !view.enabled || !view.baseUrl || !view.secretSet;
  const lockWhy = dirty || !view.baseUrl || !view.secretSet ? 'set.src.pe.needSave' : 'set.src.pe.needEnable';
  const busy = testM.isPending || runM.isPending || confirmM.isPending;
  // Duran çalışmanın kimliği: bu oturumdaki sonuç, yoksa son çalışma
  const blockedId = res?.status === 'blocked' ? (res.people?.batchId ?? view.lastBatchId) : view.lastStatus === 'blocked' ? view.lastBatchId : null;

  return (
    <SettingsCard title={t('set.src.pe.runTitle')} desc={t('set.src.pe.runDesc')}>
      <div className="pform">
        <p className="muted small">
          {t('set.src.pe.lastRun')}: {view.lastRunAt ? formatDateTime(view.lastRunAt) : t('set.src.pe.never')}{' '}
          {view.lastStatus && <Badge tone={STATUS_TONE[view.lastStatus]}>{t(`set.src.pe.status.${view.lastStatus}`)}</Badge>}
        </p>
        {view.lastStatus === 'failed' && view.lastError && <Note tone="error">{view.lastError}</Note>}
        {lock && <Note tone="warn">{t(lockWhy)}</Note>}
        <div className="setbtns">
          <Button variant="secondary" icon={PlugZap} disabled={lock || busy} loading={testM.isPending} onClick={() => testM.mutate()}>{t('set.src.pe.test')}</Button>
          <Button icon={Play} disabled={lock || busy} loading={runM.isPending} onClick={() => runM.mutate()}>{t('set.src.pe.run')}</Button>
        </div>
        {msg && <Note tone="error">{msg}</Note>}

        {test && (test.ok ? (
          <>
            <Note tone="info">{test.units === null ? t('set.src.pe.testOkNoUnits', { people: test.people ?? 0 }) : t('set.src.pe.testOk', { people: test.people ?? 0, units: test.units })}</Note>
            <div className="table-wrap">
              <table className="table table--compact">
                <thead><tr><th>{t('set.src.pe.sampleName')}</th><th>{t('set.src.pe.samplePhone')}</th><th>{t('set.src.pe.sampleRef')}</th><th>{t('set.src.pe.sampleUnit')}</th></tr></thead>
                <tbody>
                  {test.sample.slice(0, 5).map((s, i) => (
                    <tr key={i}>
                      <td>{s.name}</td>
                      <td className="table__num">•••• {s.phoneLast4}</td>
                      <td>{s.externalRef}</td>
                      <td>{s.unit} {!s.unitFound && <Badge tone="warning">{t('set.src.pe.unitMissing')}</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : <Note tone="error">{test.error ?? t('set.src.pe.errGeneric')}</Note>)}

        {res?.status === 'ok' && (
          <>
            <Note tone="info">{t('set.src.pe.runOk')}</Note>
            {res.units && <p className="muted small">{t('set.src.pe.runUnits', res.units)}</p>}
            {res.people && <p className="muted small">{t('set.src.pe.runPeople', res.people)}</p>}
          </>
        )}
        {res?.status === 'failed' && <Note tone="error">{t('set.src.pe.failedRun', { error: res.error ?? '' })}</Note>}
        {(res?.status === 'blocked' || (!res && view.lastStatus === 'blocked')) && (
          <>
            <Note tone="warn">{res?.blocked ? t('set.src.pe.blocked', res.blocked) : t('set.src.pe.blockedLast')}</Note>
            {blockedId && <div className="setbtns"><Button loading={confirmM.isPending} disabled={busy} onClick={() => confirmM.mutate(blockedId)}>{t('set.src.pe.confirm')}</Button></div>}
          </>
        )}
      </div>
    </SettingsCard>
  );
}

/** Ayarlar → Kişi kaynağı: ayar kartı + eylem kartı + son senkronlar */
export function PeopleSourceCard() {
  const qc = useQueryClient();
  const f = useSettingForm<Form>({
    queryKey: PEOPLE_SOURCE_KEY,
    load: () => peopleSourceApi.get().then((s) => ({ ...s, secret: '' })),
    // Durum alanları gönderilmez (sunucu reddeder); boş secret = kayıtlı anahtar korunur
    save: ({ secretSet: _a, secretLast4: _b, lastRunAt: _c, lastStatus: _d, lastError: _e, lastBatchId: _f, secret, ...b }) =>
      peopleSourceApi.save({ ...b, secret: secret || undefined }).then((s) => ({ ...s, secret: '' })),
    onSaved: () => qc.invalidateQueries({ queryKey: [...PEOPLE_SOURCE_KEY, 'runs'] }),
  });
  return (
    <>
      <SettingsForm f={f} />
      <RunCard view={f.data} dirty={f.dirty} />
      <PeopleSourceRuns />
    </>
  );
}
