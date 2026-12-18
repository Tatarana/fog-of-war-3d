/**
 * Salvamento: o que muda durante um envio em andamento não pode se perder quando o mestre sai do mapa
 * (bug achado no teste local da parte 1e-1).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { criarMapa } from '../../src/motor/mapa';
import type { Mapa } from '../../src/motor/tipos';
import type { PedidoGravarMapa } from '../../src/shared/mapas';

const gravados: PedidoGravarMapa[] = [];
let liberarEnvio: (() => void) | null = null;

vi.mock('../../src/dm/armazenamento', () => ({
  chaveDoRegistro: (c: string, m: string) => `${c}/${m}`,
  gravarRegistro: async () => undefined,
}));

vi.mock('../../src/dm/nuvem', () => ({
  ErroNuvem: class extends Error {},
  versaoDoConflito: () => 0,
  nuvem: {
    enviarArquivo: async () => 'chave',
    async gravarMapa(_c: string, _m: string, p: PedidoGravarMapa) {
      // O primeiro envio fica parado até o teste liberar, como uma rede lenta.
      if (!gravados.length) await new Promise<void>((ok) => (liberarEnvio = ok));
      gravados.push(p);
      return { versao: p.versaoBase + 1, atualizadoEm: 0 };
    },
  },
}));

// O salvamento usa timers e o evento "online" da janela.
vi.stubGlobal('window', { addEventListener: () => undefined, setTimeout, clearTimeout });

const { Salvamento } = await import('../../src/dm/salvamento');

describe('Salvamento', () => {
  beforeEach(() => {
    gravados.length = 0;
    liberarEnvio = null;
  });

  it('o que mudou durante um envio em andamento vai junto quando o mestre sai', async () => {
    let atual: Mapa = { ...criarMapa('Teste'), id: 'm1' };
    const s = new Salvamento(async () => ({
      mapa: atual,
      imagem: null,
      nevoa: null,
      memoria: null,
    }));
    s.iniciar('c1', 'm1', 1, false);

    const primeiro = s.salvar(); // envio lento, com o mapa ainda vazio
    await new Promise((r) => setTimeout(r, 0));
    atual = { ...atual, nome: 'Com sala e personagens' }; // o mestre continua mexendo
    const saida = s.salvar(); // e clica em "Mapas"
    liberarEnvio?.();
    await Promise.all([primeiro, saida]);
    s.parar();

    expect(gravados.map((g) => g.mapa.nome)).toEqual(['Teste', 'Com sala e personagens']);
    expect(gravados.map((g) => g.versaoBase)).toEqual([1, 2]);
  });

  it('nunca grava a fotografia de outro mapa no lugar do mapa em edição', async () => {
    const outro: Mapa = { ...criarMapa('Outro'), id: 'm2' };
    const s = new Salvamento(async () => ({
      mapa: outro,
      imagem: null,
      nevoa: null,
      memoria: null,
    }));
    s.iniciar('c1', 'm1', 1, false);
    liberarEnvio = null;
    gravados.push({} as PedidoGravarMapa); // não segura o envio
    await s.salvar();
    expect(gravados).toHaveLength(1);
  });
});
