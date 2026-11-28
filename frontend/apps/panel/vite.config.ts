// Vite ayarı: panel 5173 portunda açılır (backend CORS ayarı bu adrese göre yapıldı).
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Gerçek API ile çalışırken (VITE_API_MODE=live ya da VITE_LIVE_GROUPS) /api istekleri backend'e aktarılır.
// Aynı köken üzerinden gittiği için oturum çerezi sorunsuz taşınır ve CORS'a gerek kalmaz.
// Adres VITE_API_PROXY ile değişir; .env / .env.local dosyasından da okunur (loadEnv).
/** Canlı (gerçek API) derlemede sahte API işçisi (public/mockServiceWorker.js) çıktıya girmez. */
function sahteIsciyiCikar(canli: boolean): Plugin {
  return {
    name: 'sahte-isciyi-cikar',
    apply: 'build',
    writeBundle(o) {
      if (canli && o.dir) rmSync(join(o.dir, 'mockServiceWorker.js'), { force: true });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const API = env.VITE_API_PROXY ?? 'http://localhost:3000';
  // Derlemede mod yazılmamışsa gerçek API (src/config.ts ile aynı kural)
  const canli = env.VITE_API_MODE !== 'mock';
  return {
    plugins: [react(), sahteIsciyiCikar(canli)],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: API, changeOrigin: false } },
    },
  };
});
