// Panel uygulamasının başlangıç noktası.
// Sırası: metinleri yükle → (tanıtımda) sahte API + kayıtlı rol → ekranı çiz.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { demoApi } from '@anket/api';
import { initI18n } from '@anket/i18n';
import { initTheme } from '@anket/ui';
import '@anket/ui/tokens.css';
import '@anket/ui/ui.css';
import '@anket/survey-renderer/renderer.css'; // editördeki canlı soru görünümü için
import './panel.css';
import { App } from './App';
import { API_MODE, DEMO, LIVE_GROUPS } from './config';
import { getDemoRole } from './demo';
import { ToastProvider } from './toast';

// Sunucu verisi önbelleği: sekmeye dönünce veriler yenilenir (ör. Bekleyen Anketlerim)
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: true } },
});

async function boot() {
  initI18n();
  initTheme(); // tema tercihini uygula + "sistem" seçiliyken OS değişimini dinle

  // Sahte API yalnız mock modunda kurulur; canlı işaretlenen uç grupları gerçek backend'e gider.
  if (API_MODE === 'mock') {
    const { startMockApi } = await import('@anket/api/mock');
    await startMockApi({ liveGroups: LIVE_GROUPS });
    // Rol seçimi sahte /api/me ucuna yazılır; o uç gerçeğe geçtiyse anlamı kalmaz.
    if (DEMO && !LIVE_GROUPS.includes('me')) await demoApi.setRole(getDemoRole());
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ToastProvider>
            <App />
          </ToastProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}

boot();
