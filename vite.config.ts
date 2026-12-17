import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5180 },
  // O Three.js sozinho passa de 500 kB; dividir em pedaços não ajuda numa página que precisa dele inteiro.
  build: { chunkSizeWarningLimit: 1200 },
});
