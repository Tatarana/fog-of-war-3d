import { describe, expect, it } from 'vitest';
import {
  CELULAS_POR_QUADRADO,
  acharColunasNaImagem,
  brilhoDeRGBA,
  celulasDeRGBA,
  paredesDaMascara,
  pocosComoPiso,
  portasSugeridas,
  tirarColunasDaMascara,
} from '../../src/motor';

const L = 16;
const K = CELULAS_POR_QUADRADO;

/** Número estável por posição (textura das pedras). */
const ruido = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Sala de x 1 a 11 e y 1 a 9 (piso claro com grid), cercada de parede de pedra (cinza com rejunte escuro).
 * Coluna clara com contorno escuro solta em (4.5, 4.5); estátua escura encostada na parede de cima em (8.5, 1.5).
 */
function imagem(): { rgba: Uint8ClampedArray; largura: number; altura: number } {
  const largura = 12 * L;
  const altura = 10 * L;
  const rgba = new Uint8ClampedArray(largura * altura * 4);
  for (let py = 0; py < altura; py++)
    for (let px = 0; px < largura; px++) {
      const x = px / L;
      const y = py / L;
      const naSala = x >= 1 && x < 11 && y >= 1 && y < 9;
      let v: number;
      if (naSala) {
        v = 212 + ruido(px, py) * 10;
        if (px % L === 0 || py % L === 0) v = 165;
      } else {
        // Pedras de ~0,4 quadrado com rejunte.
        const borda = px % 7 === 0 || py % 6 === 0;
        v = borda ? 70 : 125 + ruido(Math.floor(px / 7), Math.floor(py / 6)) * 40;
      }
      const dColuna = Math.hypot(x - 4.5, y - 4.5);
      if (dColuna < 0.4) v = dColuna > 0.32 ? 40 : 225;
      const dEstatua = Math.hypot(x - 8.5, y - 1.5);
      if (dEstatua < 0.42) v = 60 + ruido(px, py) * 25;
      const i = (py * largura + px) * 4;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = v;
      rgba[i + 3] = 255;
    }
  return { rgba, largura, altura };
}

describe('colunas na leitura de imagens', () => {
  const { rgba, largura, altura } = imagem();
  const c = celulasDeRGBA(rgba, 12 * K, 10 * K, L / K, 0, 0);
  // Máscara de piso simples: célula clara.
  const mascara = new Uint8Array(c.colunas * c.linhas);
  for (let i = 0; i < mascara.length; i++)
    if ((c.cor[i * 3] ?? 0) > 170 && c.dentro[i]) mascara[i] = 1;
  const b = brilhoDeRGBA(rgba, largura, altura, L, 0, 0);

  it('acha a coluna solta e a estátua encostada, e nada nas pedras da parede', () => {
    const achadas = acharColunasNaImagem(b, mascara, c.colunas, c.linhas);
    expect(achadas).toHaveLength(2);
    const perto = (x: number, y: number): boolean =>
      achadas.some((a) => Math.hypot(a.x - x, a.y - y) < 0.2);
    expect(perto(4.5, 4.5)).toBe(true);
    expect(perto(8.5, 1.5)).toBe(true);
    for (const a of achadas) expect(a.diametro).toBeGreaterThan(0.6);
  });

  it('sem as colunas na máscara, a sala vira um retângulo de 4 paredes e nenhuma porta', () => {
    const achadas = acharColunasNaImagem(b, mascara, c.colunas, c.linhas);
    const antes = paredesDaMascara(mascara, c.colunas, c.linhas, 0, 0);
    const limpa = tirarColunasDaMascara(mascara, c.colunas, c.linhas, 0, 0, achadas);
    const paredes = paredesDaMascara(limpa, c.colunas, c.linhas, 0, 0);
    expect(antes.length).toBeGreaterThan(4);
    expect(paredes).toHaveLength(4);
    expect(portasSugeridas(paredes, c, limpa)).toEqual([]);
  });
});

describe('poços na leitura de imagens', () => {
  it('lava e água viram piso na máscara; rocha marrom não', () => {
    const cores: [number, number, number][] = [
      [232, 90, 20], // lava
      [40, 110, 200], // água
      [150, 118, 72], // rocha marrom
      [200, 200, 195], // piso já é piso
    ];
    const n = cores.length;
    const c = {
      colunas: n,
      linhas: 1,
      x0: 0,
      y0: 0,
      cor: new Float32Array(cores.flat()),
      textura: new Float32Array(n),
      dentro: new Uint8Array(n).fill(1),
    };
    const r = pocosComoPiso(c, new Uint8Array([0, 0, 0, 1]));
    expect(Array.from(r.mascara)).toEqual([1, 1, 0, 1]);
    expect(r.celulas).toBe(2);
  });
});
