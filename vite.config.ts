import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5180 },
  build: {
    // O Three.js sozinho passa de 500 kB; dividir em pedaços não ajuda numa página que precisa dele inteiro.
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      input: {
        mestre: resolve(import.meta.dirname, 'index.html'),
        jogador: resolve(import.meta.dirname, 'jogador.html'),
      },
    },
  },
});
