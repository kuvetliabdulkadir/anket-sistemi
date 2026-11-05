// WhatsApp sekmesi (tasarım 7.9-3): açık/kapalı (özellik bayrağı). Entegrasyon henüz yok: alanlar soluk + "yakında".
// Açılırsa gönderim sihirbazında WhatsApp kanalı seçilebilir görünür (tanıtım).
import { settingsApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { ComingSoon, Field, Switch } from '@anket/ui';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';

export function WhatsappTab() {
  const { t } = useTranslation('admin');
  const f = useSettingForm<{ enabled: boolean }>({
    queryKey: ['settings', 'whatsapp'],
    load: settingsApi.whatsapp,
    save: (d) => settingsApi.saveWhatsapp(d.enabled),
  });
  const d = f.draft;
  return (
    <>
      <SettingsCard title={t('set.wa.title')} desc={t('set.wa.desc')} loading={!d} form={f}>
        {d && <Switch checked={d.enabled} onChange={(v) => f.set({ enabled: v })} label={t('set.wa.switch')} hint={t('set.wa.switchHint')} />}
      </SettingsCard>
      <SettingsCard title={t('set.wa.connection')}>
        <div className={'pform' + (d?.enabled ? '' : ' is-muted')} aria-disabled={!d?.enabled}>
          <Field label={t('set.wa.phoneId')} htmlFor="wa-id"><input id="wa-id" className="ui-input" disabled placeholder="—" /></Field>
          <Field label={t('set.wa.token')} htmlFor="wa-token"><input id="wa-token" className="ui-input" disabled placeholder="—" /></Field>
        </div>
        <ComingSoon title={t('set.wa.soonTitle')} label={t('set.soon')} />
      </SettingsCard>
    </>
  );
}
