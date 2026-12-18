/** Portado de `fog-of-war-cloud/tests/motor/geometria.test.ts`, com as medidas em quadrados. */
import { describe, expect, it } from 'vitest';
import {
  DISTANCIA_MINIMA,
  RAIOS_BASE,
  bloqueadoresDoMapa,
  cruzamentoDoRaio,
  distanciaAoSegmento,
  linhaBloqueada,
  objetoVisto,
  poligonoDeVisao,
  pontoNoPoligono,
  segmentosDoObjeto,
  type Objeto,
} from '../../src/motor';
import { cripta } from './cenas';

describe('cruzamentoDoRaio', () => {
  const parede = { a: [10, -5], b: [10, 5] } as const;

  it('mede a distância até a parede à frente', () => {
    expect(cruzamentoDoRaio(0, 0, 1, 0, parede)).toBeCloseTo(10);
  });

  it('ignora parede atrás, ao lado ou paralela', () => {
    expect(cruzamentoDoRaio(0, 0, -1, 0, parede)).toBeNull();
    expect(cruzamentoDoRaio(0, 20, 1, 0, parede)).toBeNull();
    expect(cruzamentoDoRaio(0, 0, 0, 1, parede)).toBeNull();
  });
});

describe('poligonoDeVisao', () => {
  it('sem paredes, é um círculo de raio R com os raios base', () => {
    const poly = poligonoDeVisao(1, 1, 0.6, []);
    expect(poly).toHaveLength(RAIOS_BASE);
    for (const [x, y] of poly) expect(Math.hypot(x - 1, y - 1)).toBeCloseTo(0.6);
  });

  it('os vértices saem em ordem de ângulo', () => {
    const poly = poligonoDeVisao(4, 7, 40, bloqueadoresDoMapa(cripta()));
    const angulos = poly.map(([x, y]) => (Math.atan2(y - 7, x - 4) + 2 * Math.PI) % (2 * Math.PI));
    const ordenados = [...angulos].sort((a, b) => a - b);
    expect(angulos.map((a) => a.toFixed(6))).toEqual(ordenados.map((a) => a.toFixed(6)));
  });

  it('porta fechada esconde a câmara; aberta, mostra', () => {
    const dentroDaCamara = { x: 15, y: 7 };
    const fechada = poligonoDeVisao(4, 7, 40, bloqueadoresDoMapa(cripta(false)));
    const aberta = poligonoDeVisao(4, 7, 40, bloqueadoresDoMapa(cripta(true)));
    expect(pontoNoPoligono(dentroDaCamara, fechada)).toBe(false);
    expect(pontoNoPoligono(dentroDaCamara, aberta)).toBe(true);
    expect(pontoNoPoligono({ x: 8, y: 4 }, fechada)).toBe(true);
  });

  it('nunca atravessa paredes: todo vértice fica dentro do salão quando a porta está fechada', () => {
    for (const [x, y] of poligonoDeVisao(6, 6, 100, bloqueadoresDoMapa(cripta()))) {
      expect(x).toBeGreaterThanOrEqual(2 - 1e-6);
      expect(x).toBeLessThanOrEqual(12 + 1e-6);
      expect(y).toBeGreaterThanOrEqual(2 - 1e-6);
      expect(y).toBeLessThanOrEqual(12 + 1e-6);
    }
  });
});

describe('objetos', () => {
  const coluna: Objeto = { id: 'col', k: 'c', x: 6, y: 6, r: 0.4 };
  const bloco: Objeto = { id: 'blo', k: 'r', x1: 0, y1: 0, x2: 0.2, y2: 0.4 };

  it('viram 16 segmentos (coluna) ou 4 (bloco), marcados com o id', () => {
    expect(segmentosDoObjeto(coluna)).toHaveLength(16);
    expect(segmentosDoObjeto(bloco)).toHaveLength(4);
    expect(segmentosDoObjeto(bloco).every((s) => s.oid === 'blo')).toBe(true);
  });

  it('a coluna faz sombra, mas ela mesma é vista', () => {
    const segs = segmentosDoObjeto(coluna);
    expect(linhaBloqueada(4, 6, 8, 6, segs)).toBe(true);
    expect(objetoVisto(coluna, { x: 4, y: 6 }, 10, segs)).toBe(true);
  });

  it('a coluna fora de alcance ou atrás de uma parede não é vista', () => {
    const segs = [...segmentosDoObjeto(coluna), { a: [5, 4], b: [5, 8] } as const];
    expect(objetoVisto(coluna, { x: 4, y: 6 }, 1, segmentosDoObjeto(coluna))).toBe(false);
    expect(objetoVisto(coluna, { x: 4, y: 6 }, 10, segs)).toBe(false);
  });
});

describe('linhaBloqueada', () => {
  it('pontos mais próximos que a distância mínima nunca se bloqueiam', () => {
    const d = DISTANCIA_MINIMA / 2;
    expect(linhaBloqueada(0, 0, d, 0, [{ a: [d / 2, -1], b: [d / 2, 1] }])).toBe(false);
  });

  it('parede no meio do caminho bloqueia; parede no ponto de destino, não', () => {
    expect(linhaBloqueada(0, 0, 4, 0, [{ a: [2, -1], b: [2, 1] }])).toBe(true);
    expect(linhaBloqueada(0, 0, 4, 0, [{ a: [4, -1], b: [4, 1] }])).toBe(false);
  });
});

describe('distanciaAoSegmento', () => {
  it('mede até o ponto mais próximo do segmento, inclusive as pontas', () => {
    expect(distanciaAoSegmento({ x: 5, y: 3 }, [0, 0], [10, 0])).toBeCloseTo(3);
    expect(distanciaAoSegmento({ x: 13, y: 4 }, [0, 0], [10, 0])).toBeCloseTo(5);
  });
});

describe('junções', () => {
  it('a visão não escapa pela junção entre porta e parede (bug achado pelo teste do filtro)', () => {
    // Sala 0..10 × 0..8 com uma porta fechada na parede sul (x de 4,5 a 5,5), vista de (4,5; 3,5).
    const segs = [
      { a: [0, 0], b: [10, 0] },
      { a: [10, 0], b: [10, 8] },
      { a: [10, 8], b: [5.5, 8] },
      { a: [4.5, 8], b: [5.5, 8] },
      { a: [4.5, 8], b: [0, 8] },
      { a: [0, 8], b: [0, 0] },
    ] as const;
    const poly = poligonoDeVisao(4.5, 3.5, 30, segs);
    expect(poly.filter(([, y]) => y > 8 + 1e-6)).toEqual([]);
  });
});
