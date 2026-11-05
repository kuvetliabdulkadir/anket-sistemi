// Vite ayarı: doldurma uygulaması 5174 portunda açılır (panel 5173'te).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5174, strictPort: true },
});
