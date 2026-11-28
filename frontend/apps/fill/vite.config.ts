// Vite ayarı: doldurma uygulaması 5174 portunda açılır (panel 5173'te).
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Gerçek API ile çalışırken (VITE_API_MODE=live ya da VITE_LIVE_GROUPS=fill) /api istekleri
// backend'e aktarılır. Aynı köken üzerinden gittiği için oturum çerezi sorunsuz taşınır.
// Adres VITE_API_PROXY ile değişir; .env / .env.local dosyasından da okunur (loadEnv).
// Taban yol: derlenmiş sürüm panelle aynı alan adında /f/ altında yayınlanır (karar 18 Kasım);
// geliştirme sunucusu kökte çalışır. Farklı yol gerekirse VITE_BASE ile değişir.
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

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const API = env.VITE_API_PROXY ?? 'http://localhost:3000';
  return {
    base: env.VITE_BASE ?? (command === 'build' ? '/f/' : '/'),
    // Derlemede mod yazılmamışsa gerçek API (panel src/config.ts ile aynı kural)
    plugins: [react(), sahteIsciyiCikar(env.VITE_API_MODE !== 'mock')],
    server: {
      port: 5174,
      strictPort: true,
      proxy: { '/api': { target: API, changeOrigin: false } },
    },
  };
});
