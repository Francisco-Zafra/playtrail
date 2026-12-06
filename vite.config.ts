import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Interfaz de la app de escritorio (Tauri). `npm run dev` arranca Vite y la ventana nativa.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: { sourcemap: false, target: 'es2022' },
});
