// Vite ayarı: panel 5173 portunda açılır (backend CORS ayarı bu adrese göre yapıldı).
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Gerçek API ile çalışırken (VITE_API_MODE=live ya da VITE_LIVE_GROUPS) /api istekleri backend'e aktarılır.
// Aynı köken üzerinden gittiği için oturum çerezi sorunsuz taşınır ve CORS'a gerek kalmaz.
// Adres VITE_API_PROXY ile değişir; .env / .env.local dosyasından da okunur (loadEnv).
export default defineConfig(({ mode }) => {
  const API = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_PROXY ?? 'http://localhost:3000';
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: API, changeOrigin: false } },
    },
  };
});
