// Ayarlar sekmesi (tasarım 5.2): tek sütun, 4 kart. Her değişiklik otomatik kaydedilir.
// Genel · Gizlilik ve sonuçlar · Doldurma deneyimi · Link kuralları
import { Select } from '../../components/Select';
import type { ReactNode } from 'react';
import { Lock, ShieldCheck, UserRound } from 'lucide-react';
import type { DraftContent, SurveySettings } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field, Switch } from '@anket/ui';
import { can, useMe } from '../../auth';
import { Note, RadioCard } from '../../components/formBits';
import { CategoryPicker } from '../CategoryPicker';
import { estimateMinutes } from './estimate';
import type { Limits } from './validate';

interface Props {
  content: DraftContent;
  limits: Limits;
  readOnly: boolean;
  onChange: (patch: Partial<DraftContent>) => void;
}

export function SettingsTab({ content, limits, readOnly, onChange }: Props) {
  const { t } = useTranslation('panel');
  const { data: me } = useMe();
  const st = content.settings;
  const set = (p: Partial<SurveySettings>) => onChange({ settings: { ...st, ...p } });
  const canNamed = can(me, 'dispatch.named'); // isimli mod ayrı yetki
  const autoMinutes = estimateMinutes(content.sections);

  const thresholdBad = st.threshold < limits.thresholdFloor || st.threshold > limits.thresholdMax;
  const refreshBad = st.privacy === 'anonymous' && st.refreshEvery < st.threshold;

  return (
    <fieldset className="settings-tab" disabled={readOnly}>
      {/* ---------- Genel ---------- */}
      <Card title={t('st.general')}>
        <Field label={t('newSurvey.name')} htmlFor="st-title">
          <input id="st-title" className="ui-input" value={content.title} maxLength={120} onChange={(e) => onChange({ title: e.target.value })} />
        </Field>
        <Field label={t('st.subtitle')} htmlFor="st-sub" hint={t('st.subtitleHint')}>
          <input id="st-sub" className="ui-input" value={content.subtitle} maxLength={80} onChange={(e) => onChange({ subtitle: e.target.value })} />
        </Field>
        <Field label={t('newSurvey.category')} htmlFor="st-cat">
          <CategoryPicker id="st-cat" value={content.categoryId} onChange={(categoryId) => onChange({ categoryId })} />
        </Field>
        <Field label={t('editor.welcome')} htmlFor="st-welcome">
          <textarea id="st-welcome" className="ui-input" rows={3} maxLength={1000} value={content.welcomeText} onChange={(e) => onChange({ welcomeText: e.target.value })} />
        </Field>
        <Field label={t('editor.thanks')} htmlFor="st-thanks">
          <textarea id="st-thanks" className="ui-input" rows={2} maxLength={1000} value={content.thankYouText} onChange={(e) => onChange({ thankYouText: e.target.value })} />
        </Field>
      </Card>

      {/* ---------- Gizlilik ve sonuçlar ---------- */}
      <Card title={t('st.privacy')}>
        <div className="radio-cards" role="radiogroup" aria-label={t('st.privacyMode')}>
          <RadioCard
            checked={st.privacy === 'anonymous'}
            onSelect={() => set({ privacy: 'anonymous' })}
            icon={<ShieldCheck size={18} />}
            title={t('st.anonymous')}
            text={t('st.anonymousText')}
          />
          <RadioCard
            checked={st.privacy === 'named'}
            onSelect={() => set({ privacy: 'named' })}
            disabled={!canNamed}
            icon={<UserRound size={18} />}
            title={t('st.named')}
            text={canNamed ? t('st.namedText') : t('st.namedNoPermission')}
          />
        </div>
        <Note>{t('st.privacyLockNote')}</Note>

        {/* Eşik yalnız anonim ankette anlamlı: isimlide kimin ne cevapladığı zaten görünüyor. */}
        {st.privacy === 'anonymous' && (
        <Field
          label={t('st.threshold')}
          htmlFor="st-threshold"
          error={thresholdBad ? t('st.thresholdError', { min: limits.thresholdFloor, max: limits.thresholdMax }) : undefined}
          hint={t('st.thresholdHint')}
        >
          <input
            id="st-threshold"
            type="number"
            className="ui-input ui-input--short"
            min={limits.thresholdFloor}
            max={limits.thresholdMax}
            value={st.threshold}
            onChange={(e) => {
              const threshold = Number(e.target.value);
              // Güncelleme aralığı eşikten küçük kalmasın (varsayılan ve en az = eşik)
              set({ threshold, refreshEvery: Math.max(st.refreshEvery, threshold) });
            }}
          />
        </Field>
        )}

        {st.privacy === 'anonymous' && (
          <Field
            label={t('st.refreshEvery')}
            htmlFor="st-refresh"
            error={refreshBad ? t('st.refreshError', { min: st.threshold }) : undefined}
            hint={t('st.refreshHint')}
          >
            <input
              id="st-refresh"
              type="number"
              className="ui-input ui-input--short"
              min={st.threshold}
              max={500}
              value={st.refreshEvery}
              onChange={(e) => set({ refreshEvery: Number(e.target.value) })}
            />
          </Field>
        )}
      </Card>

      {/* ---------- Doldurma deneyimi ---------- */}
      <Card title={t('st.experience')}>
        <Field label={t('st.layout')}>
          <div className="seg">
            {(['question', 'section'] as const).map((l) => (
              <button key={l} type="button" className={'seg__btn' + (st.layout === l ? ' is-active' : '')} aria-pressed={st.layout === l} onClick={() => set({ layout: l })}>
                {t(`st.layoutOpt.${l}`)}
              </button>
            ))}
          </div>
        </Field>
        <Switch checked={st.showProgress} onChange={(showProgress) => set({ showProgress })} label={t('st.showProgress')} disabled={readOnly} />
        <Switch checked={st.showNumbers} onChange={(showNumbers) => set({ showNumbers })} label={t('st.showNumbers')} disabled={readOnly} />
        <Switch checked={st.autoAdvance} onChange={(autoAdvance) => set({ autoAdvance })} label={t('st.autoAdvance')} hint={t('st.autoAdvanceHint')} disabled={readOnly} />
        <Switch checked={st.showReview} onChange={(showReview) => set({ showReview })} label={t('st.showReview')} hint={t('st.showReviewHint')} disabled={readOnly} />

        <div className="ed-pair">
          <Field label={t('st.defaultDays')} htmlFor="st-days" hint={t('st.defaultDaysHint')}>
            <input id="st-days" type="number" className="ui-input" min={1} max={90} value={st.defaultDays} onChange={(e) => set({ defaultDays: Number(e.target.value) })} />
          </Field>
          <Field label={t('st.estimated')} htmlFor="st-est" hint={st.estimatedMinutes == null ? t('st.estimatedAuto', { n: autoMinutes }) : t('st.estimatedManual')}>
            <input
              id="st-est"
              type="number"
              className="ui-input"
              min={1}
              max={120}
              placeholder={String(autoMinutes)}
              value={st.estimatedMinutes ?? ''}
              onChange={(e) => set({ estimatedMinutes: e.target.value === '' ? null : Number(e.target.value) })}
            />
          </Field>
        </div>
      </Card>

      {/* ---------- Link kuralları ---------- */}
      <Card title={t('st.links')} hint={t('st.linksHint')}>
        <p className="locked-row"><Lock size={14} aria-hidden="true" />{t('st.singleFill')}</p>
        <Switch checked={st.singleDevice} onChange={(singleDevice) => set({ singleDevice })} label={t('st.singleDevice')} hint={t('st.singleDeviceHint')} disabled={readOnly} />
        <Field label={t('st.takeover')} htmlFor="st-takeover">
          <Select id="st-takeover" className="ui-input" value={st.takeover} disabled={!st.singleDevice} onChange={(e) => set({ takeover: e.target.value as SurveySettings['takeover'] })}>
            <option value="sms">{t('st.takeoverOpt.sms')}</option>
            <option value="none">{t('st.takeoverOpt.none')}</option>
          </Select>
        </Field>
      </Card>
    </fieldset>
  );
}

/* ---------- Küçük parçalar ---------- */

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="st-card">
      <h2 className="st-card__title">{title}</h2>
      {hint && <p className="muted small st-card__hint">{hint}</p>}
      {children}
    </section>
  );
}
