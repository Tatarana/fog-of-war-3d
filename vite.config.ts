import { resolve } from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  // O plugin roda o Worker (API, D1 e R2 locais) junto com o Vite, no mesmo endereço.
  plugins: [cloudflare()],
  server: { port: 5180 },
  environments: {
    client: {
      build: {
        // O Three.js sozinho passa de 500 kB; dividir em pedaços não ajuda numa página que precisa dele inteiro.
        chunkSizeWarningLimit: 1200,
        rolldownOptions: {
          input: {
            mestre: resolve(import.meta.dirname, 'index.html'),
            jogador: resolve(import.meta.dirname, 'jogador.html'),
            preparar: resolve(import.meta.dirname, 'preparar.html'),
          },
        },
      },
    },
  },
});
