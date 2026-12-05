import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages sirve el sitio en /<nombre-del-repositorio>/.
// El workflow de despliegue define PAGES_BASE a partir del nombre real del repositorio.
export default defineConfig({
  base: process.env.PAGES_BASE ?? '/',
  plugins: [react()],
  // El SDK de Firebase ocupa la mayor parte del bundle (~280 kB gzip en total); es esperado.
  build: { sourcemap: false, chunkSizeWarningLimit: 1200 },
});
