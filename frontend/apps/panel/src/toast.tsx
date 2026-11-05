// Sayfa bildirimi (toast): ekranın altında kısa süre görünen tek satırlık bilgi.
// Kullanım: const toast = useToast(); toast('Taslak silindi.'). Ekran okuyucu "status" olarak duyurur.
// İsteğe bağlı eylem: toast('Excel hazır.', { label: 'İndir', onClick }) — eylemli bildirim 10 sn kalır.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '@anket/i18n';

export interface ToastAction {
  label: string;
  onClick: () => void;
}
type Show = (text: string, action?: ToastAction) => void;
const ToastContext = createContext<Show>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [msg, setMsg] = useState<{ text: string; key: number; action?: ToastAction } | null>(null);
  const show = useCallback<Show>((text, action) => setMsg({ text, key: Date.now(), action }), []);

  // 4 sn sonra kendiliğinden kapanır; yeni bildirim süreyi yeniden başlatır
  useEffect(() => {
    if (!msg) return;
    const id = window.setTimeout(() => setMsg(null), msg.action ? 10000 : 4000);
    return () => window.clearTimeout(id);
  }, [msg]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" role="status">
        {msg && (
          <div className="toast" key={msg.key}>
            <span>{msg.text}</span>
            {msg.action && (
              <button type="button" className="toast__btn" onClick={() => { msg.action!.onClick(); setMsg(null); }}>{msg.action.label}</button>
            )}
            <button type="button" className="icon-btn icon-btn--sm" aria-label={t('actions.close')} onClick={() => setMsg(null)}>
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
