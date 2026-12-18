// Panel uygulamasının başlangıç noktası.
// Sırası: metinleri yükle → (sahte modda) sahte API → ekranı çiz.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@anket/api';
import { initI18n } from '@anket/i18n';
import { initTheme } from '@anket/ui';
import '@anket/ui/tokens.css';
import '@anket/ui/ui.css';
import '@anket/survey-renderer/renderer.css'; // editördeki canlı soru görünümü için
import './panel.css';
import './shared.css';
import { App } from './App';
import { API_MODE, LIVE_GROUPS } from './config';
import { ToastProvider } from './toast';
import { FilePreviewHost } from './lib/FilePreview';

/**
 * Oturum düşmüşse (401) giriş ekranına dön.
 * Olmazsa açık duran sayfa kendi "yüklenemedi" kutusunda takılır; giriş ekranı ancak
 * /api/me kendiliğinden yenilenince gelir. ['me'] sorgusunun kendi 401'i hariç tutulur:
 * onu geçersiz kılmak sonsuz döngü olur, App zaten o durumda giriş ekranını çizer.
 */
const oturumDustu = (hata: unknown) =>
  hata instanceof ApiError && hata.status === 401 && hata.code !== 'INVALID_CREDENTIALS';
const meyiYenile = () => {
  // Yalnız oturum açıkken 401 geldiyse yenile; giriş ekranında yenilemek formu sıfırlar.
  if (queryClient.getQueryData(['me'])) {
    void queryClient.invalidateQueries({ queryKey: ['me'] });
  }
};

// Sunucu verisi önbelleği: sekmeye dönünce veriler yenilenir
const queryClient = new QueryClient({
  defaultOptions: { queries: {
    retry: (attempt, error) => attempt < 1 && !(error instanceof ApiError && error.status === 403),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  } },
  queryCache: new QueryCache({
    onError: (hata, sorgu) => {
      if (oturumDustu(hata) && sorgu.queryKey[0] !== 'me') meyiYenile();
    },
  }),
  mutationCache: new MutationCache({
    onError: (hata) => {
      if (oturumDustu(hata)) meyiYenile();
    },
  }),
});

async function boot() {
  initI18n();
  initTheme(); // tema tercihini uygula + "sistem" seçiliyken OS değişimini dinle

  // Sahte API yalnız mock modunda kurulur; canlı işaretlenen uç grupları gerçek backend'e gider.
  if (API_MODE === 'mock') {
    const { startMockApi } = await import('@anket/api/mock');
    await startMockApi({ liveGroups: LIVE_GROUPS });
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ToastProvider>
            <App />
            <FilePreviewHost />
          </ToastProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}

boot();
