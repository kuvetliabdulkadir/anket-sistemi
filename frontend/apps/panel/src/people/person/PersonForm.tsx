// Kişi formu alanları (tasarım 7.6.1). Türe göre alanlar değişir: çalışanda sicil no + portal kimliği,
// müşteride cari kod + bayi (yalnız bayi gibi davranan birimler). Entegrasyon/portal kaydında kimlik alanları kilitli.
// Ad, Türkçe kurala göre düzeltilecekse altında yeni hali gösterilir ("aHMET" → "Ahmet").
import type { GroupSummary, PersonBody, PersonType, UnitTree } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field, Switch } from '@anket/ui';
import { Note, RadioCard } from '../../components/formBits';
import { UnitSelect } from '../../components/UnitSelect';

const TYPES: PersonType[] = ['employee', 'customer', 'stakeholder'];

const titleCase = (s: string) =>
  s.trim().replace(/\s+/g, ' ').split(' ').map((w) => (w ? w.charAt(0).toLocaleUpperCase('tr') + w.slice(1).toLocaleLowerCase('tr') : w)).join(' ');

interface Props {
  b: PersonBody;
  set: (patch: Partial<PersonBody>) => void;
  tree: UnitTree;
  groups: GroupSummary[];
  isNew: boolean;
  locked: boolean;
  errors: Partial<Record<keyof PersonBody, string>>;
  needReason: boolean;
}

export function PersonForm({ b, set, tree, groups, isNew, locked, errors, needReason }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string) => t(`people.form.${k}`);
  const fixed = `${titleCase(b.firstName)} ${titleCase(b.lastName)}`;
  const typed = `${b.firstName.trim()} ${b.lastName.trim()}`;
  const dealerTypes = new Set(tree.types.filter((x) => x.dealerLike).map((x) => x.id));
  const statics = groups.filter((g) => g.kind === 'static' && g.active);

  return (
    <div className="pform">
      {locked && <Note tone="info">{f('locked')}</Note>}

      <div role="radiogroup" aria-label={f('type')} className="pform__types">
        {TYPES.map((x) => (
          <RadioCard key={x} checked={b.type === x} disabled={!isNew} onSelect={() => set({ type: x, unitId: '' })} title={t(`people.type.${x}`)} />
        ))}
      </div>
      {!isNew && <p className="muted small">{f('typeFixed')}</p>}

      <div className="pform__row">
        <Field label={f('firstName')} htmlFor="pf-first" error={errors.firstName}>
          <input id="pf-first" className="ui-input" value={b.firstName} disabled={locked} autoComplete="off" onChange={(e) => set({ firstName: e.target.value })} />
        </Field>
        <Field label={f('lastName')} htmlFor="pf-last" error={errors.lastName}>
          <input id="pf-last" className="ui-input" value={b.lastName} disabled={locked} autoComplete="off" onChange={(e) => set({ lastName: e.target.value })} />
        </Field>
      </div>
      {!locked && b.firstName.trim() && b.lastName.trim() && fixed !== typed && <p className="muted small">{t('people.form.willSave', { name: fixed })}</p>}
      {needReason && (
        <Field label={f('reason')} htmlFor="pf-reason" hint={f('reasonHint')} error={errors.reason}>
          <input id="pf-reason" className="ui-input" value={b.reason ?? ''} onChange={(e) => set({ reason: e.target.value })} />
        </Field>
      )}

      <Field label={f('phone')} htmlFor="pf-phone" hint={f('phoneHint')} error={errors.phone}>
        <input id="pf-phone" className="ui-input" inputMode="tel" placeholder="+90 5xx xxx xx xx" value={b.phone} disabled={locked} onChange={(e) => set({ phone: e.target.value })} />
      </Field>
      <Field label={f('email')} htmlFor="pf-email">
        <input id="pf-email" className="ui-input" type="email" value={b.email} onChange={(e) => set({ email: e.target.value })} />
      </Field>
      <Field label={b.type === 'customer' ? f('customerRef') : f('employeeRef')} htmlFor="pf-ref" error={errors.externalRef}>
        <input id="pf-ref" className="ui-input" value={b.externalRef} disabled={locked} onChange={(e) => set({ externalRef: e.target.value })} />
      </Field>
      <Field label={b.type === 'employee' ? f('unit') : f('dealer')} htmlFor="pf-unit" error={errors.unitId}
        hint={b.type === 'employee' ? undefined : f('dealerHint')}>
        <UnitSelect id="pf-unit" units={tree.units} value={b.unitId} empty={f('unitPick')} disabled={locked}
          only={b.type === 'employee' ? undefined : (u) => dealerTypes.has(u.typeId)} onChange={(v) => set({ unitId: v })} />
      </Field>
      {b.type === 'employee' && (
        <Field label={f('portal')} htmlFor="pf-portal" hint={f('portalHint')} error={errors.portalSub}>
          <input id="pf-portal" className="ui-input" value={b.portalSub} disabled={locked} onChange={(e) => set({ portalSub: e.target.value })} />
        </Field>
      )}

      <Switch checked={b.smsOk} onChange={(v) => set({ smsOk: v })} label={f('sms')} hint={f('smsHint')} />

      <fieldset className="pform__groups">
        <legend>{f('groups')}</legend>
        {statics.length === 0 ? <p className="muted small">{f('noGroups')}</p> : statics.map((g) => (
          <label key={g.id}>
            <input type="checkbox" checked={b.groupIds.includes(g.id)}
              onChange={(e) => set({ groupIds: e.target.checked ? [...b.groupIds, g.id] : b.groupIds.filter((x) => x !== g.id) })} />
            {g.name}
          </label>
        ))}
        <p className="muted small">{f('dynamicNote')}</p>
      </fieldset>
    </div>
  );
}
