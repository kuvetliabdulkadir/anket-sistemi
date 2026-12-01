// E-posta (SMTP) sekmesi (Faz 5 / 5.11b, K8): parola kurma / sıfırlama ve yönetici daveti bu hesapla gider.
// Anket daveti e-postayla GİTMEZ. Parola hiç gösterilmez (SMS'teki gibi "Değiştir").
// "Gönderme" (log) seçiliyken posta gitmez; geliştirmede bağlantı sunucu günlüğüne düşer.
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CircleCheck, CircleX, KeyRound, Send } from 'lucide-react';
import { settingsApi, type EmailSettings } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { Note } from '../../components/formBits';
import { Select } from '../../components/Select';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';

type EmailForm = EmailSettings & { secret: string };
const KEY = ['settings', 'email'] as const;

function ProviderCard() {
  const { t } = useTranslation('admin');
  const [editSecret, setEditSecret] = useState(false);
  const f = useSettingForm<EmailForm>({
    queryKey: KEY,
    load: () => settingsApi.email().then((s) => ({ ...s, secret: '' })),
    save: ({ secretSet: _s, secretLast4: _l, source: _k, ...b }) => settingsApi.saveEmail(b).then((s) => ({ ...s, secret: '' })),
    onSaved: () => setEditSecret(false),
  });
  const d = f.draft;
  const smtp = d?.driver === 'smtp';
  const err = (k: string) =>
    f.errors[k] ? t(f.errors[k] === 'insecure' ? 'set.email.err.insecure' : `set.email.err.${k}`) : undefined;
  // Sunucu parolayı istediyse (sunucu/port/kullanıcı değişti) kutu açılır, hata görünür
  const secretOpen = editSecret || (d ? !d.secretSet : false) || !!f.errors.secret;

  return (
    <SettingsCard title={t('set.email.provider')} desc={t('set.email.providerDesc')} loading={!d}
      form={{ ...f, reset: () => { f.reset(); setEditSecret(false); } }}>
      {d && (
        <div className="pform">
          {/* .env yedeği kullanılıyor: parola sunucuda, panelden kaydedilirse panel ayarı geçerli olur */}
          {d.source === 'env' && <Note>{t('set.email.envNote')}</Note>}
          <Field label={t('set.email.driver')} htmlFor="em-drv" error={err('driver')}>
            <Select id="em-drv" className="ui-input" value={d.driver} onChange={(e) => f.set({ driver: e.target.value as EmailSettings['driver'] })}>
              <option value="smtp">{t('set.email.driverSmtp')}</option>
              <option value="log">{t('set.email.driverLog')}</option>
            </Select>
          </Field>
          {!smtp && <Note tone="warn">{t('set.email.logNote')}</Note>}
          {smtp && (
            <>
              <div className="pform__row">
                <Field label={t('set.email.host')} htmlFor="em-host" error={err('host')}>
                  <input id="em-host" className="ui-input" value={d.host} placeholder="smtp.ornek.com" autoComplete="off" onChange={(e) => f.set({ host: e.target.value })} />
                </Field>
                <Field label={t('set.email.port')} htmlFor="em-port" error={err('port')}>
                  <input id="em-port" className="ui-input table__num" type="number" min={1} max={65535} value={d.port} onChange={(e) => f.set({ port: Number(e.target.value) })} />
                </Field>
              </div>
              <Field label={t('set.email.security')} htmlFor="em-sec" hint={t('set.email.securityHint')} error={err('security')}>
                <Select id="em-sec" className="ui-input" value={d.security} onChange={(e) => f.set({ security: e.target.value as EmailSettings['security'] })}>
                  <option value="starttls">STARTTLS</option>
                  <option value="tls">TLS</option>
                  <option value="none">{t('set.email.securityNone')}</option>
                </Select>
              </Field>
              <div className="pform__row">
                <Field label={t('set.email.username')} htmlFor="em-user" hint={t('set.email.usernameHint')}>
                  <input id="em-user" className="ui-input" value={d.username} autoComplete="off" onChange={(e) => f.set({ username: e.target.value })} />
                </Field>
                <Field label={t('set.email.secret')} htmlFor="em-secret" hint={secretOpen ? t('set.email.secretHint') : undefined} error={err('secret')}>
                  {secretOpen ? (
                    <input id="em-secret" className="ui-input" type="password" value={d.secret} autoComplete="new-password" onChange={(e) => f.set({ secret: e.target.value })} />
                  ) : (
                    <div className="setsecret">
                      <span className="table__num">{`•••• ${d.secretLast4 ?? ''}`}</span>
                      <Button variant="secondary" size="sm" icon={KeyRound} onClick={() => setEditSecret(true)}>{t('set.email.secretChange')}</Button>
                    </div>
                  )}
                </Field>
              </div>
              <div className="pform__row">
                <Field label={t('set.email.from')} htmlFor="em-from" error={err('from')}>
                  <input id="em-from" className="ui-input" type="email" value={d.from} placeholder="anket@ornek.com" onChange={(e) => f.set({ from: e.target.value })} />
                </Field>
                <Field label={t('set.email.fromName')} htmlFor="em-name" error={err('fromName')}>
                  <input id="em-name" className="ui-input" value={d.fromName} maxLength={60} onChange={(e) => f.set({ fromName: e.target.value })} />
                </Field>
              </div>
            </>
          )}
        </div>
      )}
    </SettingsCard>
  );
}

function TestCard() {
  const { t } = useTranslation('admin');
  const [to, setTo] = useState('');
  const m = useMutation({ mutationFn: () => settingsApi.emailTest(to) });
  const secs = (ms: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(ms / 1000);
  const kod = (c: string) => t(`set.email.code.${c}`, { defaultValue: c });
  return (
    <SettingsCard title={t('set.email.test')} desc={t('set.email.testDesc')}>
      <div className="settest">
        <Field label={t('set.email.testTo')} htmlFor="em-to" error={m.error ? t('set.email.testInvalid') : undefined}>
          <input id="em-to" className="ui-input" type="email" value={to} onChange={(e) => { setTo(e.target.value); m.reset(); }} />
        </Field>
        <Button variant="secondary" icon={Send} loading={m.isPending} disabled={!to.trim()} onClick={() => m.mutate()}>{t('set.email.testSend')}</Button>
      </div>
      {m.data && (m.data.ok
        ? <p className="settest__res is-ok" role="status"><CircleCheck size={16} aria-hidden="true" />{t('set.email.testOk', { s: secs(m.data.ms) })}</p>
        : <p className="settest__res is-bad" role="alert"><CircleX size={16} aria-hidden="true" />{t('set.email.testFail', { reason: kod(m.data.errorCode ?? '') })}</p>)}
    </SettingsCard>
  );
}

export function EmailTab() {
  return (
    <>
      <ProviderCard />
      <TestCard />
    </>
  );
}
