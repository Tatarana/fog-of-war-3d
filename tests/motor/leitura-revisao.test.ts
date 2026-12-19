import { describe, expect, it } from 'vitest';
import {
  CELULAS_POR_QUADRADO,
  EXEMPLO_AREAS,
  EXEMPLO_PORTAS,
  aplicarPortaSugerida,
  criarMapa,
  gruposDeParedes,
  paredesDaMascara,
  paredesDuvidosas,
  portasSugeridas,
  type Celulas,
  type Ponto,
} from '../../src/motor';

const K = CELULAS_POR_QUADRADO;

function leitura(
  areas: readonly (readonly [number, number, number, number])[],
  largura: number,
  altura: number,
): { c: Celulas; m: Uint8Array } {
  const colunas = largura * K;
  const linhas = altura * K;
  const m = new Uint8Array(colunas * linhas);
  for (let cy = 0; cy < linhas; cy++)
    for (let cx = 0; cx < colunas; cx++) {
      const qx = (cx + 0.5) / K;
      const qy = (cy + 0.5) / K;
      if (areas.some(([x, y, w, h]) => qx >= x && qx < x + w && qy >= y && qy < y + h))
        m[cy * colunas + cx] = 1;
    }
  const n = colunas * linhas;
  const c: Celulas = {
    colunas,
    linhas,
    x0: 0,
    y0: 0,
    cor: new Float32Array(n * 3),
    textura: new Float32Array(n),
    dentro: new Uint8Array(n).fill(1),
  };
  return { c, m };
}

describe('revisão das sugestões', () => {
  it('agrupa as paredes ligadas pelas pontas', () => {
    const paredes: [Ponto, Ponto][] = [
      [
        [0, 0],
        [2, 0],
      ],
      [
        [2, 0],
        [2, 2],
      ],
      [
        [5, 5],
        [6, 5],
      ],
    ];
    const g = gruposDeParedes(paredes);
    expect(g[0]).toBe(g[1]);
    expect(g[2]).not.toBe(g[0]);
  });

  it('destaca como duvidosas as paredes curtas, fora do grid e de caixinhas pequenas', () => {
    const paredes: [Ponto, Ponto][] = [
      [
        [0, 0],
        [10, 0],
      ], // boa
      [
        [0, 0],
        [0, 0.6],
      ], // curta
      [
        [3.3, 2.6],
        [7.7, 6.2],
      ], // fora do grid nas duas pontas
      [
        [20, 20],
        [21, 20],
      ], // caixinha 1 × 1
      [
        [21, 20],
        [21, 21],
      ],
      [
        [21, 21],
        [20, 21],
      ],
      [
        [20, 21],
        [20, 20],
      ],
    ];
    const d = paredesDuvidosas(paredes, gruposDeParedes(paredes));
    expect(d).toEqual([false, true, true, true, true, true, true]);
  });

  it('sugere uma porta em cada passagem entre sala e corredor da masmorra de exemplo', () => {
    const { c, m } = leitura(EXEMPLO_AREAS, 28, 22);
    const paredes = paredesDaMascara(m, c.colunas, c.linhas, 0, 0);
    const portas = portasSugeridas(paredes, c, m);
    expect(portas).toHaveLength(EXEMPLO_PORTAS.length);
    // Cada porta do exemplo cai dentro de uma abertura sugerida.
    for (const [x, y] of EXEMPLO_PORTAS) {
      const achou = portas.some(([p, q]) => {
        const naLinha = p[0] === q[0] ? Math.abs(x - p[0]) < 1e-9 : Math.abs(y - p[1]) < 1e-9;
        const dentro =
          x >= Math.min(p[0], q[0]) - 1e-9 &&
          x <= Math.max(p[0], q[0]) + 1e-9 &&
          y >= Math.min(p[1], q[1]) - 1e-9 &&
          y <= Math.max(p[1], q[1]) + 1e-9;
        return naLinha && dentro;
      });
      expect(achou).toBe(true);
    }
  });

  it('aceitar uma porta fecha a abertura com parede e porta de largura normal', () => {
    const mapa = aplicarPortaSugerida(criarMapa('t'), [20, 10], [22, 10]);
    expect(mapa.portas).toHaveLength(1);
    const porta = mapa.portas[0];
    expect(porta && Math.abs(porta.a[0] - porta.b[0])).toBeCloseTo(1);
    const total = mapa.paredes.reduce((s, w) => s + Math.abs(w.b[0] - w.a[0]), 0);
    expect(total).toBeCloseTo(1);
  });
});
