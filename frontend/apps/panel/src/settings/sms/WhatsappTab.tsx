// WhatsApp sekmesi (tasarım 7.9-3, Faz 5 / 5.11): Kanal aç/kapa · Meta hesabı · Webhook · Bağlantı durumu + deneme.
// Erişim anahtarı hiç gösterilmez (SMS'teki gibi): "Değiştir" ile yeni değer girilir, boşsa eskisi korunur.
// İki kart aynı kaydı paylaşır (useSettingForm fields): biri kaydedince diğerindeki düzenleme kaybolmaz.
// Canlıda Meta hesabı yoksa WhatsApp kullanılmaz, mesajlar SMS'e düşer (sunucu kuralı).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX, Copy, KeyRound, PlugZap } from 'lucide-react';
import { settingsApi, type WhatsappSettings } from '@anket/api';
import { formatRelative, useTranslation } from '@anket/i18n';
import { Badge, Button, Field, Skeleton, Switch } from '@anket/ui';
import { Note } from '../../components/formBits';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';
import { useToast } from '../../toast';

type WaForm = WhatsappSettings & { token: string; appSecret: string };
const KEY = ['settings', 'whatsapp'] as const;
const bos = (s: WhatsappSettings): WaForm => ({ ...s, token: '', appSecret: '' });
const load = () => settingsApi.whatsapp().then(bos);

/** Sunucunun hata kodu → ekrandaki metin; bilinmeyen kod olduğu gibi gösterilir. */
function useKod() {
  const { t } = useTranslation('admin');
  return (kod: string) => t(`set.wa.code.${kod}`, { defaultValue: kod });
}

function SwitchCard() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const f = useSettingForm<WaForm>({
    queryKey: KEY,
    load,
    fields: ['enabled'],
    save: (d) => settingsApi.saveWhatsapp({ enabled: d.enabled }).then(bos),
    // Mesaj şablonları sekmesindeki "WhatsApp açık mı" özeti de yenilensin
    onSaved: () => void qc.invalidateQueries({ queryKey: [...KEY, 'summary'] }),
  });
  const d = f.draft;
  return (
    <SettingsCard title={t('set.wa.title')} desc={t('set.wa.desc')} loading={!d} form={f}>
      {d && (
        <>
          <Switch checked={d.enabled} onChange={(v) => f.set({ enabled: v })} label={t('set.wa.switch')} hint={t('set.wa.switchHint')} />
          {d.enabled && !d.connected && <Note tone="warn">{t('set.wa.noAccount')}</Note>}
        </>
      )}
    </SettingsCard>
  );
}

function AccountCard() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const [editToken, setEditToken] = useState(false);
  const f = useSettingForm<WaForm>({
    queryKey: KEY,
    load,
    fields: ['phoneNumberId', 'wabaId', 'apiVersion', 'token'],
    save: (d) =>
      settingsApi
        .saveWhatsapp({ enabled: d.enabled, phoneNumberId: d.phoneNumberId, wabaId: d.wabaId, apiVersion: d.apiVersion, token: d.token })
        .then(bos),
    onSaved: () => { setEditToken(false); void qc.invalidateQueries({ queryKey: ['settings', 'templates'] }); },
  });
  const d = f.draft;
  const err = (k: string) => (f.errors[k] ? t(`set.wa.err.${k}`) : undefined);
  // İlk kayıtta anahtar alanı doğrudan açık
  const tokenOpen = editToken || (d ? !d.tokenSet : false);

  return (
    <SettingsCard title={t('set.wa.account')} desc={t('set.wa.accountDesc')} loading={!d}
      form={{ ...f, reset: () => { f.reset(); setEditToken(false); } }}>
      {d && (
        <div className="pform">
          <div className="pform__row">
            <Field label={t('set.wa.phoneId')} htmlFor="wa-id" hint={t('set.wa.phoneIdHint')} error={err('phoneNumberId')}>
              <input id="wa-id" className="ui-input table__num" inputMode="numeric" value={d.phoneNumberId} autoComplete="off"
                onChange={(e) => f.set({ phoneNumberId: e.target.value.trim() })} />
            </Field>
            <Field label={t('set.wa.wabaId')} htmlFor="wa-waba" hint={t('set.wa.wabaIdHint')} error={err('wabaId')}>
              <input id="wa-waba" className="ui-input table__num" inputMode="numeric" value={d.wabaId} autoComplete="off"
                onChange={(e) => f.set({ wabaId: e.target.value.trim() })} />
            </Field>
          </div>
          <div className="pform__row">
            <Field label={t('set.wa.token')} htmlFor="wa-token" hint={tokenOpen ? t('set.wa.tokenHint') : undefined} error={err('secret')}>
              {tokenOpen ? (
                <input id="wa-token" className="ui-input" type="password" value={d.token} autoComplete="new-password"
                  onChange={(e) => f.set({ token: e.target.value })} />
              ) : (
                <div className="setsecret">
                  <span className="table__num">{`•••• ${d.tokenLast4 ?? ''}`}</span>
                  <Button variant="secondary" size="sm" icon={KeyRound} onClick={() => setEditToken(true)}>{t('set.wa.tokenChange')}</Button>
                </div>
              )}
            </Field>
            <Field label={t('set.wa.apiVersion')} htmlFor="wa-ver" hint={t('set.wa.apiVersionHint')} error={err('apiVersion')}>
              <input id="wa-ver" className="ui-input table__num" value={d.apiVersion} placeholder="v25.0" autoComplete="off"
                onChange={(e) => f.set({ apiVersion: e.target.value.trim() })} />
            </Field>
          </div>
        </div>
      )}
    </SettingsCard>
  );
}

/** Salt okunur değer + kopyala düğmesi (adres, doğrulama kodu). */
function CopyValue({ id, value }: { id: string; value: string }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast(t('set.wa.hook.copied'));
    } catch {
      // Pano izni yoksa değer ekranda duruyor; elle seçilebilir.
    }
  }
  return (
    <div className="setsecret">
      <span id={id} className="table__num setcopy">{value}</span>
      <Button variant="secondary" size="sm" icon={Copy} onClick={copy}>{t('set.wa.hook.copy')}</Button>
    </div>
  );
}

// Webhook kartı (göç 058): Meta durum bildirimleri. Adres ve doğrulama kodu salt okunur (Meta paneline
// girilir); uygulama anahtarı erişim anahtarı gibi geri okunmaz, "Değiştir" ile yeni değer girilir.
function WebhookCard() {
  const { t } = useTranslation('admin');
  const [editSecret, setEditSecret] = useState(false);
  const f = useSettingForm<WaForm>({
    queryKey: KEY,
    load,
    fields: ['appSecret'],
    save: (d) =>
      settingsApi
        .saveWhatsapp({ enabled: d.enabled, phoneNumberId: d.phoneNumberId, wabaId: d.wabaId, apiVersion: d.apiVersion, appSecret: d.appSecret })
        .then(bos),
    onSaved: () => setEditSecret(false),
  });
  const d = f.draft;
  const w = d?.webhook ?? null;
  const hata = f.errors.appSecret;
  const err = hata ? t(hata === 'noAccount' ? 'set.wa.err.appSecretNoAccount' : 'set.wa.err.appSecret') : undefined;
  const secretOpen = editSecret || (w ? !w.appSecretSet : false);

  return (
    <SettingsCard title={t('set.wa.hook.title')} desc={t('set.wa.hook.desc')} loading={!d}
      form={{ ...f, reset: () => { f.reset(); setEditSecret(false); } }}>
      {d && !w && <Note tone="info">{t('set.wa.hook.needAccount')}</Note>}
      {d && w && (
        <div className="pform">
          <Field label={t('set.wa.hook.url')} htmlFor="wa-hook-url">
            {w.url ? <CopyValue id="wa-hook-url" value={w.url} /> : <Note tone="warn">{t('set.wa.hook.noUrl')}</Note>}
          </Field>
          {w.verifyToken && (
            <Field label={t('set.wa.hook.verifyToken')} htmlFor="wa-hook-token">
              <CopyValue id="wa-hook-token" value={w.verifyToken} />
            </Field>
          )}
          <Field label={t('set.wa.hook.appSecret')} htmlFor="wa-hook-secret" hint={secretOpen ? t('set.wa.hook.appSecretHint') : undefined} error={err}>
            {secretOpen ? (
              <input id="wa-hook-secret" className="ui-input" type="password" value={d.appSecret} autoComplete="new-password"
                onChange={(e) => f.set({ appSecret: e.target.value.trim() })} />
            ) : (
              <div className="setsecret">
                <span className="table__num">{`•••• ${w.appSecretLast4 ?? ''}`}</span>
                <Button variant="secondary" size="sm" icon={KeyRound} onClick={() => setEditSecret(true)}>{t('set.wa.tokenChange')}</Button>
              </div>
            )}
          </Field>
          {!w.appSecretSet && <Note tone="warn">{t('set.wa.hook.appSecretMissing')}</Note>}
          <dl className="setstat">
            <div>
              <dt>{t('set.wa.hook.lastWebhook')}</dt>
              <dd>{w.lastWebhookAt ? formatRelative(w.lastWebhookAt) : t('set.wa.hook.never')}</dd>
            </div>
          </dl>
        </div>
      )}
    </SettingsCard>
  );
}

function StatusCard() {
  const { t } = useTranslation('admin');
  const kod = useKod();
  const qc = useQueryClient();
  const s = useQuery({ queryKey: KEY, queryFn: load }).data;
  // Deneme sonrası son hata / son başarı sunucuda güncellenir: kaydı yeniden oku
  const m = useMutation({ mutationFn: settingsApi.whatsappTest, onSettled: () => qc.invalidateQueries({ queryKey: KEY }) });
  const r = m.data;
  return (
    <SettingsCard title={t('set.wa.status')} desc={t('set.wa.statusDesc')}
      aside={<Button variant="secondary" size="sm" icon={PlugZap} loading={m.isPending} disabled={!s?.connected} onClick={() => m.mutate()}>{t('set.wa.test')}</Button>}>
      {!s ? <Skeleton height={60} /> : (
        <dl className="setstat">
          <div>
            <dt>{t('set.wa.account')}</dt>
            <dd>{s.connected
              ? <Badge tone="success"><CircleCheck size={12} aria-hidden="true" /> {t('set.wa.connected')}</Badge>
              : <Badge tone="neutral">{t('set.wa.notConnected')}</Badge>}</dd>
          </div>
          <div><dt>{t('set.wa.lastSuccess')}</dt><dd>{s.lastSuccessAt ? formatRelative(s.lastSuccessAt) : '—'}</dd></div>
          <div><dt>{t('set.wa.lastError')}</dt><dd>{s.lastErrorCode ? kod(s.lastErrorCode) : '—'}</dd></div>
        </dl>
      )}
      {r && (r.ok
        ? <p className="settest__res is-ok" role="status"><CircleCheck size={16} aria-hidden="true" />{t('set.wa.testOk', { name: r.name, phone: r.phone, quality: r.quality ?? '—' })}</p>
        : <p className="settest__res is-bad" role="alert"><CircleX size={16} aria-hidden="true" />{t('set.wa.testFail', { reason: kod(r.errorCode) })}</p>)}
      {m.isError && <p className="settest__res is-bad" role="alert"><CircleX size={16} aria-hidden="true" />{t('set.err.save')}</p>}
    </SettingsCard>
  );
}

export function WhatsappTab() {
  return (
    <>
      <SwitchCard />
      <AccountCard />
      <WebhookCard />
      <StatusCard />
    </>
  );
}
