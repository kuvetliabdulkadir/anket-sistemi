// Genel sekmesi (tasarım 7.9-1): Şirket (ad, logo, dil, saat dilimi) · Sonuç eşiği alt sınırı (K3) · Destek iletişimi
// · Aksiyon takibi aç/kapa (24 Kasım). Kartlar aynı ayar kaydını paylaşır; her kart yalnız kendi alanlarını kaydeder.
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ImageUp, Trash2 } from 'lucide-react';
import { settingsApi, type GeneralSettings } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Switch, logoYenile } from '@anket/ui';
import { Note } from '../../components/formBits';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';

const KEY = ['settings', 'general'] as const;
const MAX_LOGO = 512 * 1024;

function useGeneral(fields: (keyof GeneralSettings)[], onSaved?: () => void) {
  return useSettingForm<GeneralSettings>({ queryKey: KEY, load: settingsApi.general, save: kaydet, fields, onSaved });
}

/** Kaydedince üst çubuktaki logo da hemen yenilensin. */
async function kaydet(b: GeneralSettings) {
  const r = await settingsApi.saveGeneral(b);
  logoYenile();
  return r;
}

function CompanyCard() {
  const { t } = useTranslation('admin');
  const f = useGeneral(['companyName', 'logo', 'language']);
  const file = useRef<HTMLInputElement>(null);
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const d = f.draft;

  // Logo yalnız PNG/SVG, en çok 512 KB; tarayıcıda okunur (gerçekte files.upload ile sunucuya gider)
  function pickLogo(fl: File | undefined) {
    setLogoErr(null);
    if (!fl) return;
    if (!['image/png', 'image/svg+xml'].includes(fl.type)) return setLogoErr(t('set.gen.logoType'));
    if (fl.size > MAX_LOGO) return setLogoErr(t('set.gen.logoSize'));
    const r = new FileReader();
    r.onload = () => f.set({ logo: String(r.result) });
    r.readAsDataURL(fl);
  }

  return (
    <SettingsCard title={t('set.gen.company')} desc={t('set.gen.companyDesc')} loading={!d} form={f}>
      {d && (
        <div className="pform">
          <Field label={t('set.gen.companyName')} htmlFor="sg-name" error={f.errors.companyName ? t('set.err.required') : undefined}>
            <input id="sg-name" className="ui-input" value={d.companyName} maxLength={80} onChange={(e) => f.set({ companyName: e.target.value })} />
          </Field>
          <Field label={t('set.gen.logo')} hint={logoErr ? undefined : t('set.gen.logoHint')} error={logoErr ?? (f.errors.logo ? t('set.gen.logoSize') : undefined)}>
            <div className="setlogo">
              <div className="setlogo__preview" aria-label={t('set.gen.logoPreview')}>
                {d.logo ? <img src={d.logo} alt={t('set.gen.logoAlt', { name: d.companyName })} /> : <span>{d.companyName}</span>}
              </div>
              <div className="setlogo__acts">
                <input ref={file} type="file" accept="image/png,image/svg+xml" hidden onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
                <Button variant="secondary" size="sm" icon={ImageUp} onClick={() => file.current?.click()}>{t(d.logo ? 'set.gen.logoChange' : 'set.gen.logoUpload')}</Button>
                {d.logo && <Button variant="ghost" size="sm" icon={Trash2} onClick={() => f.set({ logo: null })}>{t('set.gen.logoRemove')}</Button>}
              </div>
            </div>
          </Field>
          {/* Dil seçimi kaldırıldı: sistem yalnız Türkçe */}
          <Field label={t('set.gen.timezone')} htmlFor="sg-tz" hint={t('set.gen.timezoneHint')}>
            <input id="sg-tz" className="ui-input" value="Europe/Istanbul (UTC+3)" readOnly />
          </Field>
        </div>
      )}
    </SettingsCard>
  );
}

function ThresholdCard() {
  const { t } = useTranslation('admin');
  const f = useGeneral(['thresholdFloor']);
  const d = f.draft;
  const v = d?.thresholdFloor ?? 5;
  return (
    <SettingsCard title={t('set.gen.threshold')} desc={t('set.gen.thresholdDesc')} loading={!d} form={f}>
      {d && (
        <div className="pform">
          <Field label={t('set.gen.thresholdLabel')} htmlFor="sg-th" hint={t('set.gen.thresholdHint')} error={f.errors.thresholdFloor ? t('set.gen.thresholdRange') : undefined}>
            <div className="setnum">
              <input id="sg-th" className="ui-input" type="number" min={5} max={1000} step={1} value={v}
                onChange={(e) => f.set({ thresholdFloor: Math.round(Number(e.target.value)) })} />
              <span className="muted small">{t('set.gen.thresholdUnit')}</span>
            </div>
          </Field>
          {v < 5 && v >= 3 && <Note tone="warn">{t('set.gen.thresholdLow')}</Note>}
          {f.dirty && <Note>{t('set.gen.thresholdNote')}</Note>}
        </div>
      )}
    </SettingsCard>
  );
}

function SupportCard() {
  const { t } = useTranslation('admin');
  const f = useGeneral(['supportContact']);
  const d = f.draft;
  return (
    <SettingsCard title={t('set.gen.support')} desc={t('set.gen.supportDesc')} loading={!d} form={f}>
      {d && (
        <Field label={t('set.gen.supportLabel')} htmlFor="sg-sup" hint={t('set.gen.supportHint')}>
          <input id="sg-sup" className="ui-input" value={d.supportContact} maxLength={120} onChange={(e) => f.set({ supportContact: e.target.value })} />
        </Field>
      )}
    </SettingsCard>
  );
}

/** Kapalıyken aksiyon izinleri düşer: menü ve rapordaki "aksiyon aç" düğmeleri gizlenir. */
function ActionsCard() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  // Kaydedince oturum (izinler) yenilensin: menü hemen değişsin
  const f = useGeneral(['actionsEnabled'], () => qc.invalidateQueries({ queryKey: ['me'] }));
  const d = f.draft;
  return (
    <SettingsCard title={t('set.gen.actions')} desc={t('set.gen.actionsDesc')} loading={!d} form={f}>
      {d && (
        <div className="pform">
          <Switch checked={d.actionsEnabled !== false} onChange={(v) => f.set({ actionsEnabled: v })} label={t('set.gen.actionsLabel')} />
          {d.actionsEnabled === false && <Note>{t('set.gen.actionsOffNote')}</Note>}
        </div>
      )}
    </SettingsCard>
  );
}

export function GeneralTab() {
  return (
    <>
      <CompanyCard />
      <ThresholdCard />
      <SupportCard />
      <ActionsCard />
    </>
  );
}
