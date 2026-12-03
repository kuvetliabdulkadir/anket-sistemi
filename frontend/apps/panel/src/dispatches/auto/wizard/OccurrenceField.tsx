// Kural sihirbazı ② Tetikleyici: "Kaçıncı olayda gönderilsin" (plan K17).
// Kişinin bu olaydaki sırası: ör. yalnız ilk alışveriş, tekrar edenler, 3.–5. servis. Sayım olay tarihine
// göre; istenirse yalnız son N gün ve yalnız aynı işlem türü sayılır. Hiçbiri seçilmezse herkese gider.
import { useState } from 'react';
import type { RuleConfig } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field } from '@anket/ui';
import { RadioCard } from '../../../components/formBits';

type Occ = NonNullable<RuleConfig['occurrence']>;
type Kip = 'all' | 'first' | 'repeat' | 'custom';

const kipi = (o: RuleConfig['occurrence']): Kip =>
  !o ? 'all' : o.min === 1 && o.max === 1 ? 'first' : o.min === 2 && o.max === null ? 'repeat' : 'custom';

const sayi = (v: string): number | null => (v.trim() === '' ? null : Math.max(1, Math.floor(Number(v)) || 1));

export function OccurrenceField({ c, hasCategories, onChange }: {
  c: RuleConfig;
  hasCategories: boolean;
  onChange: (patch: Partial<RuleConfig>) => void;
}) {
  const { t } = useTranslation('panel');
  const o = c.occurrence;
  // "Özel aralık" başlangıç değerleri (2, sınırsız) "Tekrar edenler" ile aynı: kipi değerden tahmin edersek
  // seçim anında geri atlar. Bu yüzden kullanıcının seçtiği kip ayrıca tutulur.
  const [elle, setElle] = useState(false);
  const kip: Kip = elle && o ? 'custom' : kipi(o);
  const ek = { withinDays: o?.withinDays ?? null, sameCategory: o?.sameCategory ?? false };
  const sec = (k: Kip) => {
    setElle(k === 'custom');
    const yeni: Record<Kip, Occ | null> = {
      all: null,
      first: { min: 1, max: 1, ...ek },
      repeat: { min: 2, max: null, ...ek },
      custom: { min: o?.min ?? 2, max: o?.max ?? null, ...ek },
    };
    onChange({ occurrence: yeni[k] });
  };
  const guncelle = (patch: Partial<Occ>) => o && onChange({ occurrence: { ...o, ...patch } });

  return (
    <>
      <h3 className="wz-sub">{t('auto.w.occ')}</h3>
      <p className="muted small">{t('auto.w.occHint')}</p>
      <div className="radio-cards" role="radiogroup" aria-label={t('auto.w.occ')}>
        <RadioCard checked={kip === 'all'} onSelect={() => sec('all')} title={t('auto.w.occAll')} />
        <RadioCard checked={kip === 'first'} onSelect={() => sec('first')} title={t('auto.w.occFirst')} />
        <RadioCard checked={kip === 'repeat'} onSelect={() => sec('repeat')} title={t('auto.w.occRepeat')} />
        <RadioCard checked={kip === 'custom'} onSelect={() => sec('custom')} title={t('auto.w.occCustom')} />
      </div>
      {o && kip === 'custom' && (
        <div className="wz-row">
          <Field label={t('auto.w.occMin')} htmlFor="rw-occ-min">
            <input id="rw-occ-min" type="number" min={1} className="ui-input ui-input--short" value={o.min}
              onChange={(e) => guncelle({ min: sayi(e.target.value) ?? 1 })} />
          </Field>
          <Field label={t('auto.w.occMax')} htmlFor="rw-occ-max" hint={t('auto.w.occMaxHint')}>
            <input id="rw-occ-max" type="number" min={o.min} className="ui-input ui-input--short" value={o.max ?? ''}
              onChange={(e) => guncelle({ max: sayi(e.target.value) })} />
          </Field>
        </div>
      )}
      {o && (
        <div className="wz-row">
          <Field label={t('auto.w.occWithin')} htmlFor="rw-occ-days" hint={t('auto.w.occWithinHint')}>
            <input id="rw-occ-days" type="number" min={1} className="ui-input ui-input--short" value={o.withinDays ?? ''}
              onChange={(e) => guncelle({ withinDays: sayi(e.target.value) })} />
          </Field>
          {hasCategories && (
            <label className="wz-check">
              <input type="checkbox" checked={o.sameCategory} onChange={(e) => guncelle({ sameCategory: e.target.checked })} />
              <span>{t('auto.w.occSameCategory')}</span>
            </label>
          )}
        </div>
      )}
    </>
  );
}
