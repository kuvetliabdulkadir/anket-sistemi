// Ortak panel bileşenleri (tasarım 2.5). Metinleri dışarıdan alırlar (çeviri uygulamada yapılır).
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ComponentType, type ReactNode } from 'react';
import { CircleAlert, Loader2, Lock, ShieldCheck, UserRound, X } from 'lucide-react';

/* ---------- Buton ---------- */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean; // işlem sürüyor: buton kilitlenir, solda dönen ikon
  icon?: ComponentType<{ size?: number }>;
}

export function Button({ variant = 'primary', size = 'md', loading, icon: Icon, children, className = '', disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      className={`ui-btn ui-btn--${variant} ui-btn--${size} ${className}`}
    >
      {loading ? <Loader2 size={16} className="ui-spin" aria-hidden="true" /> : Icon && <Icon size={16} />}
      {children}
    </button>
  );
}

/* ---------- Rozet (durum etiketi) ---------- */
export type Tone = 'neutral' | 'info' | 'success' | 'primary' | 'warning' | 'error';
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`ui-badge ui-badge--${tone}`}>{children}</span>;
}

/** Anonim / İsimli rozeti */
export function PrivacyBadge({ anonymous, label }: { anonymous: boolean; label: string }) {
  return (
    <span className={`ui-badge ui-badge--${anonymous ? 'success' : 'warning'}`}>
      {anonymous ? <ShieldCheck size={14} aria-hidden="true" /> : <UserRound size={14} aria-hidden="true" />}
      {label}
    </span>
  );
}

/* ---------- Kart ---------- */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`ui-card ${className}`}>{children}</div>;
}

/* ---------- Boş / hata / yetkisiz durumları ---------- */
interface StateProps {
  icon?: ComponentType<{ size?: number }>;
  title: string;
  text?: string;
  action?: ReactNode;
}

/** Boş durum: ikon + başlık + bir cümle + tek eylem */
export function EmptyState({ icon: Icon, title, text, action }: StateProps) {
  return (
    <div className="ui-state">
      {Icon && <div className="ui-state__icon"><Icon size={28} /></div>}
      <h2 className="ui-state__title">{title}</h2>
      {text && <p className="ui-state__text">{text}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title, text, action }: StateProps) {
  return <EmptyState icon={CircleAlert} title={title} text={text} action={action} />;
}

export function ForbiddenState({ title, text, action }: StateProps) {
  return <EmptyState icon={Lock} title={title} text={text} action={action} />;
}

/* ---------- İskelet yükleyici ---------- */
export function Skeleton({ height = 16, width = '100%' }: { height?: number; width?: number | string }) {
  return <span className="ui-skeleton" style={{ height, width }} aria-hidden="true" />;
}

/* ---------- "Yakında" yer tutucusu (yapay zekâ vb.; süs ikonu yok) ---------- */
export function ComingSoon({ title, label }: { title: string; label: string }) {
  return (
    <div className="ui-soon">
      <span>{title}</span>
      <Badge>{label}</Badge>
    </div>
  );
}

/* ---------- Pencere (modal) ---------- */
interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  closeLabel: string; // sağ üstteki X'in ekran okuyucu metni
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}

/**
 * Tarayıcının kendi <dialog> öğesi: odak pencerede kalır, Esc ile kapanır.
 * Dışarı tıklayınca kapanmaz (yarım kalan form yanlışlıkla kaybolmasın).
 */
export function Modal({ open, title, onClose, closeLabel, children, footer, width = 520 }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ui-modal"
      style={{ width }}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault(); // Esc: kapatmayı React durumu yönetsin
        onClose();
      }}
    >
      {open && (
        <>
          <header className="ui-modal__head">
            <h2 id={titleId} className="ui-modal__title">{title}</h2>
            <button type="button" className="ui-modal__close" onClick={onClose} aria-label={closeLabel}>
              <X size={18} />
            </button>
          </header>
          <div className="ui-modal__body">{children}</div>
          {footer && <footer className="ui-modal__foot">{footer}</footer>}
        </>
      )}
    </dialog>
  );
}

/* ---------- Form alanı: etiket + alan + ipucu/hata ---------- */
interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}

export function Field({ label, htmlFor, hint, error, children }: FieldProps) {
  return (
    <div className={'ui-field' + (error ? ' is-invalid' : '')}>
      <label className="ui-field__label" htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? (
        <p className="ui-field__error" role="alert">{error}</p>
      ) : (
        hint && <p className="ui-field__hint">{hint}</p>
      )}
    </div>
  );
}

/* ---------- Açma/kapama düğmesi ---------- */
interface SwitchProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, label, hint, disabled }: SwitchProps) {
  const id = useId();
  return (
    <div className="ui-switch-row">
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        disabled={disabled}
        className={'ui-switch' + (checked ? ' is-on' : '')}
        onClick={() => onChange(!checked)}
      >
        <span className="ui-switch__knob" />
      </button>
      <label htmlFor={id} className="ui-switch-row__text">
        <span>{label}</span>
        {hint && <span className="ui-switch-row__hint">{hint}</span>}
      </label>
    </div>
  );
}
