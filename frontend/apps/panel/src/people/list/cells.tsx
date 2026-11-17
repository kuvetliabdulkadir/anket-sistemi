// Kişi listesi hücreleri: tür rozeti, maskeli telefon (izinle "Göster"), kaynak, SMS izni, durum.
import { useState } from 'react';
import { Check, Eye, EyeOff, Lock, X } from 'lucide-react';
import { ApiError, peopleApi, type PersonListItem } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, type Tone } from '@anket/ui';
import { StepUpDialog } from '../../components/StepUpDialog';
import { roleName, usePersonRoles } from '../../hooks/usePersonRoles';
import { RevealReasonDialog } from './RevealReasonDialog';
import { useToast } from '../../toast';

// Sistem rollerinin alışılmış renkleri; kurumun eklediği rol nötr görünür.
const TYPE_TONE: Record<string, Tone> = { employee: 'info', customer: 'primary', stakeholder: 'neutral' };

/** Kişinin TÜM rolleri. Tek rolü varsa tek rozet; çoklu rolde hepsi yan yana. */
export function RoleBadges({ roles }: { roles: string[] }) {
  const { roles: katalog } = usePersonRoles();
  return (
    <span className="pl-roles">
      {roles.map((code) => (
        <Badge key={code} tone={TYPE_TONE[code] ?? 'neutral'}>{roleName(katalog, code)}</Badge>
      ))}
    </span>
  );
}

/**
 * Maskeli telefon; "Telefonu açık görme" izni varsa göz düğmesi açık halini getirir.
 *
 * Akış: göze basılınca GEREKÇE penceresi açılır (zorunlu, her açmada sorulur), sonra istek
 * gider. Sunucu üç kapı koyuyor (bkz. backend people.service.revealPhone): izin, 2FA
 * kurulumu ve son 5 dakikada girilmiş kod. Son kapı STEPUP_REQUIRED ile bildirilir: kod
 * penceresi açılır, kod doğrulanınca istek AYNI gerekçeyle kendiliğinden yeniden denenir.
 * Her açılış — reddedilenler dahil — sunucuda denetim günlüğüne yazılır.
 */
export function PhoneCell({ p, canReveal }: { p: PersonListItem; canReveal: boolean }) {
  const { t } = useTranslation('panel');
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState(false);
  const [sor, setSor] = useState(false);
  const [bekle, setBekle] = useState(false);
  // Kod penceresinden sonra yeniden denemek için gerekçe tutulur.
  const [gerekce, setGerekce] = useState('');
  if (!p.phoneMasked) return <span className="muted">{t('people.noPhone')}</span>;

  const ad = `${p.firstName} ${p.lastName}`;

  async function ac(justification: string): Promise<void> {
    setBekle(true);
    try {
      setOpen((await peopleApi.revealPhone(p.id, justification)).phone);
      setSor(false);
    } catch (err) {
      const kod = err instanceof ApiError ? err.code : '';
      // Kod penceresi açılır; doğrulanınca onDone aynı gerekçeyle yeniden dener.
      if (kod === 'STEPUP_REQUIRED') {
        setSor(false);
        setStepUp(true);
      } else {
        setSor(false);
        toast(t(kod === 'TOTP_REQUIRED' ? 'people.err.revealTotp' : 'people.err.reveal'));
      }
    } finally {
      setBekle(false);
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
            onClick={() => setSor(true)}>
            <Eye size={14} />
          </button>
        ))}
      {/* Gerekçe zorunlu ve her açmada sorulur; denetim kaydına yazılır. */}
      <RevealReasonDialog
        open={sor}
        personName={ad}
        loading={bekle}
        onClose={() => setSor(false)}
        onSubmit={(g) => { setGerekce(g); void ac(g); }}
      />
      {/* Kod penceresinde gerekçe sorulmaz: gerekçe açma isteğinin kendisinde. */}
      <StepUpDialog
        open={stepUp}
        askReason={false}
        onClose={() => setStepUp(false)}
        onDone={() => { setStepUp(false); void ac(gerekce); }}
      />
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
