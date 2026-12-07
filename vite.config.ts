import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Interfaz de la app de escritorio (Tauri). `npm run dev` arranca Vite y la ventana nativa.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  // hls.js (~580 kB) va en su propio trozo y solo se carga al abrir un tráiler; en una app local
  // no retrasa el arranque, así que se sube el umbral del aviso.
  build: { sourcemap: false, target: 'es2022', chunkSizeWarningLimit: 700 },
});
