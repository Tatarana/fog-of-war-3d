// Carrega os dados FICTÍCIOS de desenvolvimento no D1 local (nunca remoto).
import { wrangler } from './wrangler.mjs';

wrangler(['d1', 'execute', 'DB', '--local', '--file', 'seeds/dev.sql']);
console.log('\nSeed de desenvolvimento carregado (D1 local).');
