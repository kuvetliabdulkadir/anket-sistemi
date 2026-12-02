// Doldurma ekranı sekmesi (tasarım 7.9-5): varsayılan karşılama ve teşekkür metinleri, logo konumu, canlı önizleme.
// Gizlilik metni SABİTTİR (anonimlik vaadi yöneticiye bırakılmaz): önizlemede doldurma uygulamasının kendi metninden gösterilir.
// Anonim / isimli seçici yalnız önizlemeyi değiştirir (anketin türü gönderimde seçilir), kaydedilmez.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, UserRound } from 'lucide-react';
import { settingsApi, type FillScreenSettings } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field, OzbagAmblem } from '@anket/ui';
import { Note, RadioCard } from '../../components/formBits';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';

const POS: FillScreenSettings['logoPosition'][] = ['left', 'center', 'hidden'];
const MODLAR = ['anonymous', 'named'] as const;

export function FillTab() {
  const { t } = useTranslation('admin');
  const [mod, setMod] = useState<(typeof MODLAR)[number]>('anonymous'); // yalnız önizleme
  const { t: tf } = useTranslation('fill');
  const general = useQuery({ queryKey: ['settings', 'general'], queryFn: settingsApi.general }).data;
  const f = useSettingForm<FillScreenSettings>({ queryKey: ['settings', 'fill'], load: settingsApi.fill, save: settingsApi.saveFill });
  const d = f.draft;
  const err = (k: string) => (f.errors[k] ? t('set.fill.length') : undefined);

  return (
    <>
      <SettingsCard title={t('set.fill.texts')} desc={t('set.fill.textsDesc')} loading={!d} form={f}>
        {d && (
          <div className="pform">
            <Field label={t('set.fill.welcome')} htmlFor="sf-w" hint={t('set.fill.chars', { n: d.welcome.length })} error={err('welcome')}>
              <textarea id="sf-w" className="ui-input" rows={3} maxLength={400} value={d.welcome} onChange={(e) => f.set({ welcome: e.target.value })} />
            </Field>
            <Field label={t('set.fill.thanks')} htmlFor="sf-t" hint={t('set.fill.chars', { n: d.thanks.length })} error={err('thanks')}>
              <textarea id="sf-t" className="ui-input" rows={2} maxLength={400} value={d.thanks} onChange={(e) => f.set({ thanks: e.target.value })} />
            </Field>
            <fieldset className="pform__groups">
              <legend>{t('set.fill.logoPos')}</legend>
              <div className="pform__types" role="radiogroup" aria-label={t('set.fill.logoPos')}>
                {POS.map((p) => <RadioCard key={p} checked={d.logoPosition === p} onSelect={() => f.set({ logoPosition: p })} title={t(`set.fill.pos.${p}`)} />)}
              </div>
            </fieldset>
            <Note>{t('set.fill.perSurvey')}</Note>
          </div>
        )}
      </SettingsCard>

      <SettingsCard title={t('set.fill.preview')} desc={t('set.fill.previewDesc')} loading={!d}>
        {d && (
          <>
          {/* Gizlilik metni anketin türüne göre değişir: ikisi de görülebilsin */}
          <div className="pform__types fillprev__mode" role="radiogroup" aria-label={t('set.fill.privacyMode')}>
            {MODLAR.map((m) => <RadioCard key={m} checked={mod === m} onSelect={() => setMod(m)} title={t(`set.fill.mode.${m}`)} />)}
          </div>
          <div className="fillprev">
            {d.logoPosition !== 'hidden' && (
              <div className={'fillprev__logo is-' + d.logoPosition}>
                {general?.logo ? <img src={general.logo} alt="" /> : <OzbagAmblem label={general?.companyName || undefined} />}
              </div>
            )}
            <p className="fillprev__welcome">{d.welcome}</p>
            <div className={'fillprev__privacy is-' + mod}>
              {mod === 'anonymous' ? (
                <>
                  <strong><ShieldCheck size={16} aria-hidden="true" />{tf('intro.anonymousTitle')}</strong>
                  <p>{tf('intro.anonymousP1')}</p>
                  <p>{tf('intro.anonymousP2')}</p>
                </>
              ) : (
                <>
                  <strong><UserRound size={16} aria-hidden="true" />{tf('intro.namedTitle')}</strong>
                  <p>{tf('intro.namedP1')}</p>
                  <p>{tf('intro.namedP2')}</p>
                </>
              )}
            </div>
            <p className="fillprev__fixed muted small">{t('set.fill.fixed')}</p>
            <hr />
            <p className="fillprev__thanks">{d.thanks}</p>
          </div>
          </>
        )}
      </SettingsCard>
    </>
  );
}
