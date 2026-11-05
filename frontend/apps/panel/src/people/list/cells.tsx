// Kişi listesi hücreleri: tür rozeti, maskeli telefon (izinle "Göster"), kaynak, SMS izni, portal, durum.
import { useState } from 'react';
import { Check, Eye, EyeOff, Lock, Minus, X } from 'lucide-react';
import { peopleApi, type PersonListItem, type PersonType } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, type Tone } from '@anket/ui';

const TYPE_TONE: Record<PersonType, Tone> = { employee: 'info', customer: 'primary', stakeholder: 'neutral' };

export function TypeBadge({ type }: { type: PersonType }) {
  const { t } = useTranslation('panel');
  return <Badge tone={TYPE_TONE[type]}>{t(`people.type.${type}`)}</Badge>;
}

/** Maskeli telefon; "Telefonu açık görme" izni varsa göz düğmesi açık halini getirir (sunucuda loglanır) */
export function PhoneCell({ p, canReveal }: { p: PersonListItem; canReveal: boolean }) {
  const { t } = useTranslation('panel');
  const [open, setOpen] = useState<string | null>(null);
  if (!p.phoneMasked) return <span className="muted">{t('people.noPhone')}</span>;
  return (
    <span className="pphone table__num">
      {open ?? p.phoneMasked}
      {canReveal && (open
        ? (
          <button type="button" className="icon-btn icon-btn--sm" aria-label={t('people.hidePhone', { name: `${p.firstName} ${p.lastName}` })} title={t('people.hidePhone', { name: `${p.firstName} ${p.lastName}` })}
            onClick={() => setOpen(null)}>
            <EyeOff size={14} />
          </button>
        )
        : (
          <button type="button" className="icon-btn icon-btn--sm" aria-label={t('people.revealPhone', { name: `${p.firstName} ${p.lastName}` })} title={t('people.revealHint')}
            onClick={async () => setOpen((await peopleApi.revealPhone(p.id)).phone)}>
            <Eye size={14} />
          </button>
        ))}
    </span>
  );
}

export function SourceCell({ p }: { p: PersonListItem }) {
  const { t } = useTranslation('panel');
  const locked = p.source === 'integration' || p.source === 'portal';
  return (
    <span className="psource" title={locked ? t('people.lockedHint') : undefined}>
      {locked && <Lock size={12} aria-hidden="true" />}{t(`people.source.${p.source}`)}
    </span>
  );
}

export const YesNo = ({ on, yes, no }: { on: boolean; yes: string; no: string }) =>
  on ? <span className="pyes" title={yes}><Check size={15} aria-label={yes} /></span> : <span className="pno" title={no}><X size={15} aria-label={no} /></span>;

export const PortalCell = ({ on, label }: { on: boolean; label: string }) =>
  on ? <span className="pyes" title={label}><Check size={15} aria-label={label} /></span> : <span className="muted"><Minus size={15} aria-hidden="true" /></span>;

export function StatusCell({ active }: { active: boolean }) {
  const { t } = useTranslation('panel');
  return <Badge tone={active ? 'success' : 'neutral'}>{t(active ? 'people.active' : 'people.inactive')}</Badge>;
}
