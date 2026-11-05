// /onizleme: panelin editöründeki "Önizle" bu sayfayı çerçeve içinde açar (tasarım 5.4).
// Anket panelden postMessage ile gelir; YALNIZ panel adresinden gelen mesaj kabul edilir.
// Cevaplar hiçbir yere kaydedilmez (previewBackend); üstte sabit "Önizleme" bandı durur.
import { useEffect, useMemo, useState } from 'react';
import { Eye } from 'lucide-react';
import { isPreviewMessage, type Answers, type FillSurvey, type PreviewMessage } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { previewBackend } from './backend';
import { FillFlow } from './FillFlow';

/** Önizleme isteğini kabul ettiğimiz tek adres: panel (gerçekte panel alan adı) */
const PANEL_ORIGIN = import.meta.env.VITE_PANEL_ORIGIN ?? 'http://localhost:5173';

/** Panele mesaj: hedef adres her zaman panel (başka sayfa dinleyemesin) */
function toPanel(msg: PreviewMessage) {
  window.parent?.postMessage(msg, PANEL_ORIGIN);
}

export function PreviewEntry() {
  const { t } = useTranslation('fill');
  const [state, setState] = useState<{ survey: FillSurvey; nonce: number } | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== PANEL_ORIGIN || !isPreviewMessage(e.data)) return; // yabancı mesajı yok say
      if (e.data.type === 'anket-preview:show') setState({ survey: e.data.survey, nonce: e.data.nonce });
    };
    window.addEventListener('message', onMessage);
    toPanel({ type: 'anket-preview:ready' }); // hazırız
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Her yeni anket/nonce için yeni sahte arka uç (akış baştan başlar)
  const backend = useMemo(() => (state ? previewBackend(state.survey) : null), [state]);

  return (
    <>
      <div className="preview-band" role="status">
        <Eye size={16} aria-hidden="true" />
        {t('preview.band')}
      </div>
      {state && backend ? (
        <FillFlow
          key={state.nonce}
          token="onizleme"
          backend={backend}
          onAnswersChange={(answers: Answers) => toPanel({ type: 'anket-preview:answers', answers })}
        />
      ) : (
        <div className="fill-page" />
      )}
    </>
  );
}
