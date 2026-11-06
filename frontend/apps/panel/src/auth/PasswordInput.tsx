// Parola alanı + "göster/gizle" düğmesi.
//
// Neden gerekli: parola yıldızlı olduğu için tarayıcının kendiliğinden doldurduğu
// bir değer ya da yanlış tuş fark edilmez; kullanıcı kaydettiğini sandığı parolayla
// giriş yapamaz. Göster düğmesi bunu gözle doğrulanabilir yapar.
import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from '@anket/i18n';

interface Props {
  id: string;
  value: string;
  onChange: (v: string) => void;
  /** 'new-password' yeni parola alanlarında, 'current-password' girişte. */
  autoComplete: 'new-password' | 'current-password';
  autoFocus?: boolean;
}

export function PasswordInput({ id, value, onChange, autoComplete, autoFocus }: Props) {
  const { t } = useTranslation('panel');
  const [gorunur, setGorunur] = useState(false);

  return (
    <div className="pwfield">
      <input
        id={id}
        className="ui-input pwfield__input"
        type={gorunur ? 'text' : 'password'}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="pwfield__toggle"
        aria-label={gorunur ? t('auth.password.hide') : t('auth.password.show')}
        title={gorunur ? t('auth.password.hide') : t('auth.password.show')}
        aria-pressed={gorunur}
        onClick={() => setGorunur(!gorunur)}
      >
        {gorunur ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
