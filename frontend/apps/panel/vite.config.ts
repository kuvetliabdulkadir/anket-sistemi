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

/**
 * Canlı derlemede VITE_FILL_URL gerçek adres olmalı: .env.local'deki localhost değeri derlemeye de girer,
 * çıktı canlıya kopyalanınca önizleme ve davet linkleri çalışmaz. Değer .env.production.local'e yazılır;
 * bilerek yerel deneme derlemesi için VITE_YEREL_DERLEME=1.
 */
function adresDenetimi(deger: string | undefined, yerel: boolean): Plugin {
  return {
    name: 'adres-denetimi',
    apply: 'build',
    buildStart() {
      if (yerel) return;
      if (!deger || /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(deger))
        throw new Error(
          `VITE_FILL_URL canlı adres değil (${deger ?? 'yazılmamış'}). .env.production.local dosyasına gerçek adresi yazın ` +
            '(ör. https://anket.kurum.com/f) ya da yerel deneme derlemesi için VITE_YEREL_DERLEME=1 verin.',
        );
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const API = env.VITE_API_PROXY ?? 'http://localhost:3000';
  // Açık mod yoksa geliştirme mock, üretim gerçek API kullanır (src/config.ts).
  const canli = env.VITE_API_MODE === 'live' ||
    (env.VITE_API_MODE !== 'mock' && (process.env.NODE_ENV ? process.env.NODE_ENV === 'production' : command === 'build'));
  const markaMock = !canli && !(env.VITE_LIVE_GROUPS ?? '').split(',').some((grup) => grup.trim() === 'settingsCore');
  return {
    plugins: [
      react(),
      {
        name: 'marka-acilis-modu',
        transformIndexHtml: (html) => markaMock
          ? html.replace('<script src="/boot-logo.js">', '<script src="/boot-logo.js" data-mock-branding>')
          : html,
      },
      sahteIsciyiCikar(canli),
      adresDenetimi(env.VITE_FILL_URL, !canli || (process.env.VITE_YEREL_DERLEME ?? env.VITE_YEREL_DERLEME) === '1'),
    ],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: API, changeOrigin: false } },
      // Sunucu açılır açılmaz giriş dosyasından başlayarak modülleri çevirir; ilk açılış beklemez
      warmup: { clientFiles: ['./src/main.tsx'] },
    },
  };
});
