import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Motor e formato do mapa: código puro, roda no Node.
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
