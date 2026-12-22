import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

/** Stand-in da porta `Importacao` do fog-of-war-cloud: a Dona de Teste é mestra de uma campanha. */
const FOW_FALSO = `
import { WorkerEntrypoint } from 'cloudflare:workers';
const dona = (q) => q && q.provedor === 'dev' && q.sub === 'dono';
export class Importacao extends WorkerEntrypoint {
  async campanhas(q) {
    if (!dona(q)) return [];
    return [{ id: 'c-fow', nome: 'Cripta do cloud', papel: 'mestre',
      mapas: [{ id: 'm-fow', nome: 'Salão', atualizadoEm: 1767225600000 }] }];
  }
  async nevoa(q, c, m) {
    if (!dona(q) || c !== 'c-fow' || m !== 'm-fow') return null;
    return new Blob(['NDG1-falso']).stream();
  }
}
export default { fetch: () => new Response('fow-falso') };
`;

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
              // O fog-of-war (cloud) de mentira: responde como a porta `Importacao` dele.
              serviceBindings: { FOW: { name: 'fow-falso', entrypoint: 'Importacao' } },
              workers: [
                {
                  name: 'fow-falso',
                  modules: true,
                  compatibilityDate: '2026-12-01',
                  script: FOW_FALSO,
                },
              ],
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
