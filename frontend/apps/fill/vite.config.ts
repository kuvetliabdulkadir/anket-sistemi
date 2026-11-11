// Vite ayarı: doldurma uygulaması 5174 portunda açılır (panel 5173'te).
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Gerçek API ile çalışırken (VITE_API_MODE=live ya da VITE_LIVE_GROUPS=fill) /api istekleri
// backend'e aktarılır. Aynı köken üzerinden gittiği için oturum çerezi sorunsuz taşınır.
// Adres VITE_API_PROXY ile değişir; .env / .env.local dosyasından da okunur (loadEnv).
export default defineConfig(({ mode }) => {
  const API = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_PROXY ?? 'http://localhost:3000';
  return {
    plugins: [react()],
    server: {
      port: 5174,
      strictPort: true,
      proxy: { '/api': { target: API, changeOrigin: false } },
    },
  };
});
