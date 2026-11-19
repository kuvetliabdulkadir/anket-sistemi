// Doldurma uygulamasının başlangıç noktası.
// Sırası: metinleri yükle → (tanıtımda) sahte API'yi başlat → ekranı çiz.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initI18n, useTranslation } from '@anket/i18n';
import { initTheme } from '@anket/ui';
import '@anket/ui/tokens.css';
import '@anket/survey-renderer/renderer.css';
import './fill.css';
import { App } from './App';
import { API_MODE, LIVE_GROUPS } from './config';

/** Tanıtım (sahte API) modunda her ekranın altında görünür: gerçek link burada açılmaz. */
function TanitimSeridi() {
  const { t } = useTranslation('fill');
  return <div className="demo-band" role="note">{t('demoBand')}</div>;
}

async function boot() {
  initI18n();
  initTheme(); // tercihi uygula + "sistem" seçiliyken OS tema değişimini dinle

  // Sahte API yalnız mock modunda kurulur (.env'de VITE_API_MODE=live ile tamamen kapanır).
  // Önizleme (/onizleme) sunucuya hiç istek atmaz; panel çerçevesinde service worker da gerekmez.
  if (API_MODE === 'mock' && location.pathname !== '/onizleme') {
    const { startMockApi } = await import('@anket/api/mock');
    await startMockApi({ liveGroups: LIVE_GROUPS });
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
      {API_MODE === 'mock' && location.pathname !== '/onizleme' && <TanitimSeridi />}
    </StrictMode>,
  );
}

boot();
