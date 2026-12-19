import { describe, expect, it } from 'vitest';
import {
  CELULAS_POR_QUADRADO,
  EXEMPLO_AREAS,
  contornarMascara,
  juntarSobrepostas,
  limparMascara,
  paredesDaMascara,
  type Ponto,
} from '../../src/motor';

const K = CELULAS_POR_QUADRADO;

/** Máscara de piso com as áreas dadas (em quadrados), opcionalmente com serrilhado na borda. */
function mascara(
  areas: readonly (readonly [number, number, number, number])[],
  largura: number,
  altura: number,
  serrilhado = false,
): Uint8Array {
  const colunas = largura * K;
  const m = new Uint8Array(colunas * altura * K);
  for (let cy = 0; cy < altura * K; cy++)
    for (let cx = 0; cx < colunas; cx++) {
      const qx = (cx + 0.5) / K;
      const qy = (cy + 0.5) / K;
      let dentro = areas.some(([x, y, w, h]) => qx >= x && qx < x + w && qy >= y && qy < y + h);
      // Serrilhado: algumas células da borda trocam de classe, como numa leitura imperfeita.
      if (serrilhado && (cx * 7 + cy * 13) % 11 === 0) {
        const vizinha = areas.some(
          ([x, y, w, h]) => qx + 0.3 >= x && qx - 0.3 < x + w && qy + 0.3 >= y && qy - 0.3 < y + h,
        );
        const longe = areas.some(
          ([x, y, w, h]) => qx - 0.3 >= x && qx + 0.3 < x + w && qy - 0.3 >= y && qy + 0.3 < y + h,
        );
        if (vizinha && !longe) dentro = !dentro;
      }
      m[cy * colunas + cx] = dentro ? 1 : 0;
    }
  return m;
}

function ehPiso(
  areas: readonly (readonly [number, number, number, number])[],
  qx: number,
  qy: number,
): boolean {
  return areas.some(([x, y, w, h]) => qx >= x && qx < x + w && qy >= y && qy < y + h);
}

/** Arestas unitárias do grid na borda do piso (piso de um lado, resto do outro). */
function bordaEsperada(
  areas: readonly (readonly [number, number, number, number])[],
  largura: number,
  altura: number,
): string[] {
  const r: string[] = [];
  for (let y = 0; y <= altura; y++)
    for (let x = 0; x < largura; x++)
      if (ehPiso(areas, x + 0.5, y - 0.5) !== ehPiso(areas, x + 0.5, y + 0.5)) r.push(`h${x},${y}`);
  for (let x = 0; x <= largura; x++)
    for (let y = 0; y < altura; y++)
      if (ehPiso(areas, x - 0.5, y + 0.5) !== ehPiso(areas, x + 0.5, y + 0.5)) r.push(`v${x},${y}`);
  return r.sort();
}

/** Arestas unitárias cobertas pelas paredes sugeridas (só horizontais e verticais inteiras). */
function bordaSugerida(paredes: [Ponto, Ponto][]): string[] {
  const r: string[] = [];
  for (const [a, b] of paredes) {
    expect(a[0] === b[0] || a[1] === b[1]).toBe(true);
    for (const v of [...a, ...b]) expect(Number.isInteger(v)).toBe(true);
    if (a[1] === b[1])
      for (let x = Math.min(a[0], b[0]); x < Math.max(a[0], b[0]); x++) r.push(`h${x},${a[1]}`);
    else for (let y = Math.min(a[1], b[1]); y < Math.max(a[1], b[1]); y++) r.push(`v${a[0]},${y}`);
  }
  return r.sort();
}

describe('paredes sugeridas pela borda do piso', () => {
  it('uma sala retangular vira quatro paredes no grid', () => {
    const areas = [[2, 3, 5, 4]] as const;
    const p = paredesDaMascara(mascara(areas, 10, 10), 10 * K, 10 * K, 0, 0);
    expect(p).toHaveLength(4);
    expect(bordaSugerida(p)).toEqual(bordaEsperada(areas, 10, 10));
  });

  it('a masmorra de exemplo vira as paredes da borda, com as passagens abertas', () => {
    const p = paredesDaMascara(mascara(EXEMPLO_AREAS, 28, 22), 28 * K, 22 * K, 0, 0);
    expect(bordaSugerida(p)).toEqual(bordaEsperada(EXEMPLO_AREAS, 28, 22));
  });

  it('serrilhado da leitura não vira degraus: as paredes continuam retas e no grid', () => {
    // Como na leitura de verdade, a máscara passa pela limpeza antes de virar paredes.
    const m = limparMascara(mascara(EXEMPLO_AREAS, 28, 22, true), 28 * K, 22 * K);
    const p = paredesDaMascara(m, 28 * K, 22 * K, 0, 0);
    expect(bordaSugerida(p)).toEqual(bordaEsperada(EXEMPLO_AREAS, 28, 22));
  });

  it('respeita o deslocamento da grade de células', () => {
    const areas = [[1, 1, 3, 2]] as const;
    const p = paredesDaMascara(mascara(areas, 6, 6), 6 * K, 6 * K, -2, 5);
    const xs = p.flatMap(([a, b]) => [a[0], b[0]]);
    const ys = p.flatMap(([a, b]) => [a[1], b[1]]);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([
      -1, 2, 6, 8,
    ]);
  });

  it('uma sala redonda vira trechos retos curtos, sem degraus de célula', () => {
    const colunas = 12 * K;
    const m = new Uint8Array(colunas * colunas);
    for (let cy = 0; cy < colunas; cy++)
      for (let cx = 0; cx < colunas; cx++)
        if (Math.hypot((cx + 0.5) / K - 6, (cy + 0.5) / K - 6) < 4) m[cy * colunas + cx] = 1;
    const p = paredesDaMascara(m, colunas, colunas, 0, 0);
    expect(p.length).toBeGreaterThan(6);
    expect(p.length).toBeLessThan(30);
    for (const [a, b] of p) {
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThanOrEqual(0.5);
      for (const q of [a, b])
        expect(Math.abs(Math.hypot(q[0] - 6, q[1] - 6) - 4)).toBeLessThan(0.6);
    }
  });

  it('salas que só se tocam pela quina ficam com contornos separados', () => {
    const areas = [
      [1, 1, 2, 2],
      [3, 3, 2, 2],
    ] as const;
    expect(contornarMascara(mascara(areas, 6, 6), 6 * K, 6 * K)).toHaveLength(2);
  });
});

describe('juntar paredes sobrepostas', () => {
  it('a borda de duas salas vizinhas na mesma linha vira uma parede', () => {
    const r = juntarSobrepostas([
      [
        [0, 5],
        [4, 5],
      ],
      [
        [6, 5],
        [2, 5],
      ],
      [
        [8, 5],
        [9, 5],
      ],
    ]);
    expect(r).toEqual([
      [
        [0, 5],
        [6, 5],
      ],
      [
        [8, 5],
        [9, 5],
      ],
    ]);
  });
});
