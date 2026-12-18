// Kişi formu alanları (tasarım 7.6.1). Türe göre alanlar değişir: çalışanda sicil no,
// müşteride cari kod + birim. Entegrasyondan gelen kayıtta kimlik alanları kilitli.
// Ad, Türkçe kurala göre düzeltilecekse altında yeni hali gösterilir ("aHMET" → "Ahmet").
import type { BlockChannel, ChannelBlock, GroupSummary, PersonBody, PersonType, UnitTree } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button, Field, Switch } from '@anket/ui';
import { Note, RadioCard } from '../../components/formBits';
import { UnitSelect } from '../../components/UnitSelect';
import { usePersonRoles } from '../../hooks/usePersonRoles';

const titleCase = (s: string) =>
  s.trim().replace(/\s+/g, ' ').split(' ').map((w) => (w ? w.charAt(0).toLocaleUpperCase('tr') + w.slice(1).toLocaleLowerCase('tr') : w)).join(' ');

interface Props {
  b: PersonBody;
  set: (patch: Partial<PersonBody>) => void;
  tree: UnitTree;
  groups: GroupSummary[];
  locked: boolean;
  errors: Partial<Record<keyof PersonBody, string>>;
  needReason: boolean;
  /** Kayıtlı kişide numara / adres engelleri ve kaldırma */
  blocks?: ChannelBlock[];
  onUnblock?: (channel: BlockChannel) => void;
  unblocking?: BlockChannel | null;
}

export function PersonForm({ b, set, tree, groups, locked, errors, needReason, blocks = [], onUnblock, unblocking }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string) => t(`people.form.${k}`);
  const { roles } = usePersonRoles();

  // Gövdede `roles` yoksa (eski kayıt ya da ilk açılış) birincil tür tek rol sayılır.
  const secili = b.roles ?? [b.type];
  // Katalog sırası korunur; kişinin taşıdığı pasif roller de görünür, yoksa kaldırılamazlardı.
  const secilebilir = roles.filter((r) => r.status === 'active' || secili.includes(r.code));

  /** Rol işaretlenince/kaldırılınca küme ve birincil rol birlikte güncellenir. */
  const rolDegistir = (code: string, ekle: boolean) => {
    const kume = ekle ? [...secili, code] : secili.filter((x) => x !== code);
    if (kume.length === 0) return; // en az bir rol: hepsini kaldırmak kaydı anlamsız bırakır
    // Birincil rol = katalog sırasında en önde olan işaretli rol.
    const birincil = roles.find((r) => kume.includes(r.code))?.code ?? kume[0]!;
    const turDegisti = birincil !== b.type;
    set({ roles: kume, type: birincil as PersonType, ...(turDegisti ? { unitId: '' } : {}) });
  };

  const fixed = `${titleCase(b.firstName)} ${titleCase(b.lastName)}`;
  const typed = `${b.firstName.trim()} ${b.lastName.trim()}`;
  const statics = groups.filter((g) => g.kind === 'static' && g.active);

  return (
    <div className="pform">
      {locked && <Note tone="info">{f('locked')}</Note>}

      {/* Roller çoklu: mağazadan alışveriş yapan çalışan hem çalışan hem müşteri olabilir.
          Gövdedeki `type` birincil rol — listedeki sırası en önde olan işaretli rol. */}
      <div role="group" aria-label={f('roles')} className="pform__types">
        {secilebilir.map((r) => {
          const checked = secili.includes(r.code);
          return (
            <RadioCard
              key={r.code}
              multi
              checked={checked}
              // Pasif rol yeni atanamaz; kişi zaten taşıyorsa listede kalır ve kaldırılabilir.
              disabled={r.status !== 'active' && !checked}
              onSelect={() => rolDegistir(r.code, !checked)}
              title={r.name}
              text={r.status !== 'active' ? f('rolePassive') : undefined}
            />
          );
        })}
      </div>
      {errors.roles && <p className="ui-field__error">{errors.roles}</p>}
      <p className="muted small">{f('rolesHint')}</p>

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
      {/* Müşteri de bayi dışı bir birime bağlanabilir (ör. internet satışı). */}
      <Field label={f('unit')} htmlFor="pf-unit" error={errors.unitId}
        hint={b.type === 'employee' ? undefined : f('dealerHint')}>
        <UnitSelect id="pf-unit" units={tree.units} value={b.unitId} empty={f('unitPick')} disabled={locked}
          onChange={(v) => set({ unitId: v })} />
      </Field>

      {/* İletişim izinleri: kanal başına; kapalı kanaldan davet gitmez (sıradaki kanal denenir) */}
      <fieldset className="pform__consent">
        <legend>{f('consent')}</legend>
        <Switch checked={b.smsOk} onChange={(v) => set({ smsOk: v })} label={f('sms')} hint={f('smsHint')} />
        <Switch checked={b.whatsappOk} onChange={(v) => set({ whatsappOk: v })} label={f('whatsapp')} hint={f('whatsappHint')} />
        <Switch checked={b.emailOk !== false} onChange={(v) => set({ emailOk: v })} label={f('emailOk')} hint={f('emailOkHint')} />
        {/* Engel izinden ayrı: izin açık olsa da engelli numaraya / adrese gönderilmez */}
        {blocks.map((k) => (
          <div key={k.channel} className="pform__block">
            <Note tone="warn">
              {t(`people.form.block.${k.reason}`, { defaultValue: t('people.form.block.other', { reason: k.reason }) })}{' '}
              {k.until ? t('people.form.block.until', { date: formatDate(k.until) }) : t('people.form.block.permanent')}
            </Note>
            {onUnblock && (
              <Button size="sm" variant="secondary" loading={unblocking === k.channel} onClick={() => onUnblock(k.channel)}>
                {t('people.form.block.remove')}
              </Button>
            )}
          </div>
        ))}
        {blocks.length > 0 && <p className="muted small">{f('block.help')}</p>}
      </fieldset>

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
