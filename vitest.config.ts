import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        // Motor e cálculos do Modo DM: código puro, roda no Node.
        test: {
          name: 'motor',
          include: [
            'tests/motor/**/*.test.ts',
            'tests/dm/**/*.test.ts',
            'tests/shared/**/*.test.ts',
          ],
          environment: 'node',
        },
      },
      {
        // Worker: roda no workerd, com D1 e R2 locais e isolados por arquivo de teste.
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              bindings: {
                TEST_MIGRATIONS: await readD1Migrations('./migrations'),
                // Valores fixos para os testes não dependerem do .dev.vars de quem roda.
                DEV_LOGIN: '1',
                ADMIN_EMAILS: 'dono@dev.local, Admin2@Dev.Local',
                APP_URL: 'http://localhost',
                GOOGLE_CLIENT_ID: 'cliente-teste.apps.googleusercontent.com',
                GOOGLE_CLIENT_SECRET: 'segredo-teste',
              },
            },
          })),
        ],
        test: {
          name: 'worker',
          include: ['tests/worker/**/*.test.ts'],
          setupFiles: ['./tests/worker/preparar.ts'],
        },
      },
    ],
  },
});
