import { describe, expect, it } from 'vitest';
import {
  VERSAO_FORMATO,
  alinhamentoInicial,
  alinhamentoPorCantos,
  bloqueadoresDoMapa,
  criarMapa,
  limitesDaImagem,
  novoId,
  pxParaQuadrado,
  quadradoParaPx,
  realinhar,
  type ImagemPiso,
} from '../../src/motor';
import { cripta } from './cenas';

const piso = (pxPorQuadrado: number, origemX = 0, origemY = 0): ImagemPiso => ({
  chave: 'teste',
  larguraPx: 1000,
  alturaPx: 700,
  alinhamento: { pxPorQuadrado, origemX, origemY },
});

describe('conversão entre pixels e quadrados', () => {
  it('ida e volta devolvem o mesmo ponto', () => {
    const al = { pxPorQuadrado: 37.5, origemX: 12, origemY: -4 };
    const [x, y] = pxParaQuadrado(al, 500, 321);
    const [px, py] = quadradoParaPx(al, x, y);
    expect(px).toBeCloseTo(500);
    expect(py).toBeCloseTo(321);
  });

  it('a origem do grid vira (0, 0)', () => {
    expect(pxParaQuadrado({ pxPorQuadrado: 50, origemX: 20, origemY: 30 }, 20, 30)).toEqual([0, 0]);
  });

  it('imagem com o dobro da resolução e alinhamento proporcional mantém os quadrados', () => {
    const p = pxParaQuadrado({ pxPorQuadrado: 50, origemX: 10, origemY: 10 }, 260, 410);
    const q = pxParaQuadrado({ pxPorQuadrado: 100, origemX: 20, origemY: 20 }, 520, 820);
    expect(q).toEqual(p);
  });
});

describe('alinhamentoPorCantos', () => {
  it('calcula o lado e leva a origem para o canto mais próximo do topo esquerdo', () => {
    const al = alinhamentoPorCantos([130, 245], [180, 295]);
    expect(al).toEqual({ pxPorQuadrado: 50, origemX: 30, origemY: 45 });
  });

  it('aceita os cantos em qualquer ordem', () => {
    expect(alinhamentoPorCantos([180, 295], [130, 245])).toEqual(
      alinhamentoPorCantos([130, 245], [180, 295]),
    );
  });

  it('marcar vários quadrados divide a distância', () => {
    const al = alinhamentoPorCantos([100, 100], [400, 250], 6, 3);
    expect(al?.pxPorQuadrado).toBeCloseTo(50);
  });

  it('recusa um quadrado pequeno demais ou cantos repetidos', () => {
    expect(alinhamentoPorCantos([10, 10], [12, 12])).toBeNull();
    expect(alinhamentoPorCantos([10, 10], [10, 10])).toBeNull();
  });
});

describe('criarMapa', () => {
  it('sem imagem, cria um mapa vazio de 20 × 20 no formato atual', () => {
    const m = criarMapa('Vazio');
    expect(m.formato).toBe(VERSAO_FORMATO);
    expect([m.largura, m.altura]).toEqual([20, 20]);
    expect(m.paredes).toEqual([]);
    expect(m.piso).toBeNull();
  });

  it('com imagem, o tamanho em quadrados cobre a imagem inteira', () => {
    const m = criarMapa('Com imagem', piso(50));
    expect([m.largura, m.altura]).toEqual([20, 14]);
    const m2 = criarMapa('Quebrado', piso(30));
    expect([m2.largura, m2.altura]).toEqual([34, 24]);
  });

  it('o alinhamento inicial divide a largura em 25 quadrados', () => {
    expect(alinhamentoInicial(1000).pxPorQuadrado).toBe(40);
  });

  it('realinhar recalcula o tamanho sem alterar o mapa original', () => {
    const m = criarMapa('Mapa', piso(50));
    const r = realinhar(m, { pxPorQuadrado: 25, origemX: 0, origemY: 0 });
    expect([r.largura, r.altura]).toEqual([40, 28]);
    expect([m.largura, m.altura]).toEqual([20, 14]);
  });

  it('limites da imagem começam antes de zero quando a origem está dentro dela', () => {
    expect(limitesDaImagem(piso(50, 25, 0))).toEqual({ x0: -0.5, y0: 0, x1: 19.5, y1: 14 });
  });
});

describe('novoId', () => {
  it('não repete e não revela ordem', () => {
    const ids = Array.from({ length: 500 }, novoId);
    expect(new Set(ids).size).toBe(500);
    expect(ids.every((i) => /^[0-9a-z]+$/.test(i))).toBe(true);
  });
});

describe('bloqueadoresDoMapa', () => {
  it('inclui paredes e portas fechadas, mas não as abertas', () => {
    expect(bloqueadoresDoMapa(cripta(false))).toHaveLength(9);
    expect(bloqueadoresDoMapa(cripta(true))).toHaveLength(8);
  });

  it('ignora outros andares', () => {
    expect(bloqueadoresDoMapa(cripta(), 1)).toEqual([]);
  });
});
