// Doldurma uygulamasının başlangıç noktası.
// Sırası: metinleri yükle → (tanıtımda) sahte API'yi başlat → ekranı çiz.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initI18n } from '@anket/i18n';
import { initTheme } from '@anket/ui';
import '@anket/ui/tokens.css';
import '@anket/survey-renderer/renderer.css';
import './fill.css';
import { App } from './App';

async function boot() {
  initI18n();
  initTheme(); // tercihi uygula + "sistem" seçiliyken OS tema değişimini dinle

  // Tanıtım sürümü: sahte API. Gerçek backend bağlanınca .env'de VITE_DEMO=false yapılır.
  // Önizleme (/onizleme) sunucuya hiç istek atmaz; panel çerçevesinde service worker da gerekmez.
  if (import.meta.env.VITE_DEMO !== 'false' && location.pathname !== '/onizleme') {
    const { startMockApi } = await import('@anket/api/mock');
    await startMockApi();
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

boot();
