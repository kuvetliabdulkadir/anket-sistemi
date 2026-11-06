// Vite ayarı: panel 5173 portunda açılır (backend CORS ayarı bu adrese göre yapıldı).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Gerçek API ile çalışırken (VITE_DEMO=false) /api istekleri backend'e aktarılır.
// Aynı köken üzerinden gittiği için oturum çerezi sorunsuz taşınır ve CORS'a gerek kalmaz.
const API = process.env.VITE_API_PROXY ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: API, changeOrigin: false } },
  },
});
