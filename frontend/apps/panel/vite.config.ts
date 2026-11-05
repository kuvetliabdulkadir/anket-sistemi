// Vite ayarı: panel 5173 portunda açılır (backend CORS ayarı bu adrese göre yapıldı).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
});
