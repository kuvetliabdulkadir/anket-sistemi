// SMS sağlayıcı sekmesi (tasarım 7.9-2): Sağlayıcı ayarları · Bağlantı durumu (bakiye, son başarılı gönderim) · Test SMS.
// Parola/API anahtarı hiçbir zaman gösterilmez: "Değiştir" ile yeni değer girilir, boş bırakılırsa eskisi korunur.
// "Sahte sürücü (log)" yalnız geliştirme/tanıtım ortamında listelenir.
import { Select } from '../../components/Select';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX, KeyRound, RefreshCw, Send } from 'lucide-react';
import { settingsApi, type SmsSettings } from '@anket/api';
import { formatRelative, useTranslation } from '@anket/i18n';
import { Badge, Button, Field, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { API_MODE } from '../../config';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';

type SmsForm = SmsSettings & { secret: string };
const KEY = ['settings', 'sms'] as const;
const STATUS = ['settings', 'sms', 'status'] as const;
const nf = new Intl.NumberFormat('tr-TR');

function ProviderCard() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const drivers = useQuery({ queryKey: ['settings', 'sms', 'drivers'], queryFn: settingsApi.smsDrivers, staleTime: Infinity });
  const f = useSettingForm<SmsForm>({
    queryKey: KEY,
    load: () => settingsApi.sms().then((s) => ({ ...s, secret: '' })),
    save: ({ secretSet: _s, secretLast4: _l, ...b }) => settingsApi.saveSms(b).then((s) => ({ ...s, secret: '' })),
    onSaved: () => qc.invalidateQueries({ queryKey: STATUS }),
  });
  const [editSecret, setEditSecret] = useState(false);
  const d = f.draft;
  const fake = d?.driver === 'log';
  const err = (k: string) => (f.errors[k] ? t(`set.sms.err.${k}`) : undefined);
  // Sunucu anahtarı istediyse (adres/kullanıcı değişti) kutu açılır, hata görünür
  const secretOpen = editSecret || !!f.errors.secret;

  return (
    <SettingsCard title={t('set.sms.provider')} desc={t('set.sms.providerDesc')} loading={!d} form={{ ...f, reset: () => { f.reset(); setEditSecret(false); } }}>
      {d && (
        <div className="pform">
          <Field label={t('set.sms.driver')} htmlFor="ss-drv" error={err('driver')}>
            <Select id="ss-drv" className="ui-input" value={d.driver} onChange={(e) => f.set({ driver: e.target.value })}>
              {drivers.data?.filter((x) => !x.devOnly || API_MODE === 'mock' || x.id === d.driver).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
          {fake && <Note tone="warn">{t('set.sms.fakeNote')}</Note>}
          <Field label={t('set.sms.apiUrl')} htmlFor="ss-url" error={err('apiUrl')}>
            <input id="ss-url" className="ui-input" value={d.apiUrl} placeholder="https://" onChange={(e) => f.set({ apiUrl: e.target.value })} autoComplete="off" />
          </Field>
          <div className="pform__row">
            <Field label={t('set.sms.username')} htmlFor="ss-user" error={err('username')}>
              <input id="ss-user" className="ui-input" value={d.username} onChange={(e) => f.set({ username: e.target.value })} autoComplete="off" />
            </Field>
            <Field label={t('set.sms.secret')} htmlFor="ss-secret" hint={secretOpen ? t('set.sms.secretHint') : undefined} error={err('secret')}>
              {secretOpen ? (
                <input id="ss-secret" className="ui-input" type="password" value={d.secret} autoComplete="new-password" onChange={(e) => f.set({ secret: e.target.value })} />
              ) : (
                <div className="setsecret">
                  <span className="table__num">{d.secretSet ? `•••• ${d.secretLast4}` : t('set.sms.secretNone')}</span>
                  <Button variant="secondary" size="sm" icon={KeyRound} onClick={() => setEditSecret(true)}>{t('set.sms.secretChange')}</Button>
                </div>
              )}
            </Field>
          </div>
          <div className="pform__row">
            <Field label={t('set.sms.sender')} htmlFor="ss-sender" hint={t('set.sms.senderHint')} error={err('sender')}>
              <input id="ss-sender" className="ui-input" value={d.sender} maxLength={11} onChange={(e) => f.set({ sender: e.target.value.toUpperCase() })} />
            </Field>
            <Field label={t('set.sms.lowBalance')} htmlFor="ss-low" hint={t('set.sms.lowBalanceHint')} error={err('lowBalanceAt')}>
              <input id="ss-low" className="ui-input" type="number" min={0} step={100} value={d.lowBalanceAt} onChange={(e) => f.set({ lowBalanceAt: Number(e.target.value) })} />
            </Field>
          </div>
        </div>
      )}
    </SettingsCard>
  );
}

function StatusCard() {
  const { t } = useTranslation('admin');
  const q = useQuery({ queryKey: STATUS, queryFn: settingsApi.smsStatus });
  const low = useQuery({ queryKey: KEY, queryFn: () => settingsApi.sms().then((s) => ({ ...s, secret: '' })) }).data?.lowBalanceAt ?? 0;
  const s = q.data;
  return (
    <SettingsCard title={t('set.sms.status')}
      aside={<Button variant="ghost" size="sm" icon={RefreshCw} loading={q.isFetching} onClick={() => q.refetch()}>{t('set.sms.refresh')}</Button>}>
      {!s ? <Skeleton height={60} /> : (
        <dl className="setstat">
          <div>
            <dt>{t('set.sms.connection')}</dt>
            <dd>{s.connected
              ? <Badge tone="success"><CircleCheck size={12} aria-hidden="true" /> {t('set.sms.connected')}</Badge>
              : <Badge tone="error"><CircleX size={12} aria-hidden="true" /> {t('set.sms.disconnected')}</Badge>}</dd>
          </div>
          <div><dt>{t('set.sms.lastSuccess')}</dt><dd>{s.lastSuccessAt ? formatRelative(s.lastSuccessAt) : '—'}</dd></div>
          <div>
            <dt>{t('set.sms.balance')}</dt>
            <dd className={s.balance !== null && s.balance < low ? 'is-warn' : undefined}>
              {s.balance === null ? t('set.sms.balanceNone') : t('set.sms.balanceValue', { n: nf.format(s.balance) })}
            </dd>
          </div>
        </dl>
      )}
      {s && !s.connected && <Note tone="error">{t('set.sms.connError', { code: s.errorCode ?? '' })}</Note>}
      {s?.balance !== null && s && s.balance! < low && <Note tone="warn">{t('set.sms.lowNote', { n: nf.format(low) })}</Note>}
    </SettingsCard>
  );
}

function TestCard() {
  const { t } = useTranslation('admin');
  const [phone, setPhone] = useState('');
  const m = useMutation({ mutationFn: () => settingsApi.smsTest(phone) });
  const secs = (ms: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(ms / 1000);
  return (
    <SettingsCard title={t('set.sms.test')} desc={t('set.sms.testDesc')}>
      <div className="settest">
        <Field label={t('set.sms.testPhone')} htmlFor="ss-tp" error={m.error ? t('set.sms.testInvalid') : undefined}>
          <input id="ss-tp" className="ui-input" type="tel" inputMode="tel" placeholder="05xx xxx xx xx" value={phone} onChange={(e) => { setPhone(e.target.value); m.reset(); }} />
        </Field>
        <Button variant="secondary" icon={Send} loading={m.isPending} disabled={!phone.trim()} onClick={() => m.mutate()}>{t('set.sms.testSend')}</Button>
      </div>
      {m.data && (m.data.ok
        ? <p className="settest__res is-ok" role="status"><CircleCheck size={16} aria-hidden="true" />{t('set.sms.testOk', { s: secs(m.data.ms) })}</p>
        : <p className="settest__res is-bad" role="alert"><CircleX size={16} aria-hidden="true" />{t('set.sms.testFail', { code: m.data.errorCode ?? '' })}</p>)}
    </SettingsCard>
  );
}

export function SmsTab() {
  return (
    <>
      <ProviderCard />
      <StatusCard />
      <TestCard />
    </>
  );
}
