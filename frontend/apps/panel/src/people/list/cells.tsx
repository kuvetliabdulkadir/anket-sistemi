// Kişi listesi hücreleri: tür rozeti, maskeli telefon (izinle "Göster"), kaynak, SMS izni, durum.
import { useState } from 'react';
import { Check, Eye, EyeOff, Lock, X } from 'lucide-react';
import { ApiError, peopleApi, type PersonListItem, type PersonType } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, type Tone } from '@anket/ui';
import { StepUpDialog } from '../../components/StepUpDialog';
import { useToast } from '../../toast';

const TYPE_TONE: Record<PersonType, Tone> = { employee: 'info', customer: 'primary', stakeholder: 'neutral' };

export function TypeBadge({ type }: { type: PersonType }) {
  const { t } = useTranslation('panel');
  return <Badge tone={TYPE_TONE[type]}>{t(`people.type.${type}`)}</Badge>;
}

/**
 * Maskeli telefon; "Telefonu açık görme" izni varsa göz düğmesi açık halini getirir.
 *
 * Sunucu üç kapı koyuyor (bkz. backend people.service.revealPhone): izin, 2FA kurulumu ve
 * son 5 dakikada girilmiş kod. Son kapı STEPUP_REQUIRED ile bildirilir: kod penceresi
 * açılır, kod doğrulanınca istek KENDİLİĞİNDEN yeniden denenir. Her açılış — reddedilenler
 * dahil — sunucuda denetim günlüğüne yazılır.
 */
export function PhoneCell({ p, canReveal }: { p: PersonListItem; canReveal: boolean }) {
  const { t } = useTranslation('panel');
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState(false);
  if (!p.phoneMasked) return <span className="muted">{t('people.noPhone')}</span>;

  const ad = `${p.firstName} ${p.lastName}`;

  async function ac(): Promise<void> {
    try {
      setOpen((await peopleApi.revealPhone(p.id)).phone);
    } catch (err) {
      const kod = err instanceof ApiError ? err.code : '';
      // Kod penceresi açılır; doğrulanınca onDone aynı isteği yeniden dener.
      if (kod === 'STEPUP_REQUIRED') setStepUp(true);
      else toast(t(kod === 'TOTP_REQUIRED' ? 'people.err.revealTotp' : 'people.err.reveal'));
    }
  }

  return (
    <span className="pphone table__num">
      {open ?? p.phoneMasked}
      {canReveal && (open
        ? (
          <button type="button" className="icon-btn icon-btn--sm" aria-label={t('people.hidePhone', { name: ad })} title={t('people.hidePhone', { name: ad })}
            onClick={() => setOpen(null)}>
            <EyeOff size={14} />
          </button>
        )
        : (
          <button type="button" className="icon-btn icon-btn--sm" aria-label={t('people.revealPhone', { name: ad })} title={t('people.revealHint')}
            onClick={ac}>
            <Eye size={14} />
          </button>
        ))}
      {/* Gerekçe sorulur: denetim kaydına yazılıyor. */}
      <StepUpDialog open={stepUp} onClose={() => setStepUp(false)} onDone={() => { setStepUp(false); void ac(); }} />
    </span>
  );
}

export function SourceCell({ p }: { p: PersonListItem }) {
  const { t } = useTranslation('panel');
  const locked = p.source === 'integration';
  return (
    <span className="psource" title={locked ? t('people.lockedHint') : undefined}>
      {locked && <Lock size={12} aria-hidden="true" />}{t(`people.source.${p.source}`)}
    </span>
  );
}

export const YesNo = ({ on, yes, no }: { on: boolean; yes: string; no: string }) =>
  on ? <span className="pyes" title={yes}><Check size={15} aria-label={yes} /></span> : <span className="pno" title={no}><X size={15} aria-label={no} /></span>;

export function StatusCell({ active }: { active: boolean }) {
  const { t } = useTranslation('panel');
  return <Badge tone={active ? 'success' : 'neutral'}>{t(active ? 'people.active' : 'people.inactive')}</Badge>;
}
