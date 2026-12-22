import { describe, expect, it } from 'vitest';
import {
  CONFIANCA_MINIMA,
  EXEMPLO_AREAS,
  acumularFaixa,
  detectarGrid,
  escalarAlinhamento,
  luminanciaRGBA,
  novosPerfis,
  perfisDeBorda,
  refinarGridPerto,
} from '../../src/motor';

/** Gerador determinístico, para as imagens de teste saírem sempre iguais. */
function aleatorio(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Opcoes {
  largura: number;
  altura: number;
  lado: number;
  ox: number;
  oy: number;
  /** Salas em quadrados; o grid só aparece dentro delas. Sem salas, o grid cobre tudo. */
  salas?: readonly (readonly [number, number, number, number])[];
  linhaClara?: boolean;
  ruido?: number;
  semGrid?: boolean;
  semente?: number;
  /** Contraste das linhas do grid (0 a 1); 1 por padrão. */
  forcaDaLinha?: number;
  /** Degraus de brilho entre blocos de 8 × 8 px, como os da compressão JPEG. */
  blocosJpeg?: number;
}

/** Imagem de luminância parecida com um mapa pintado: rocha com ruído, piso nas salas e linhas de grid. */
function imagem(o: Opcoes): Float32Array {
  const r = aleatorio(o.semente ?? 1);
  const lum = new Float32Array(o.largura * o.altura);
  const ruido = o.ruido ?? 25;
  const naSala = (x: number, y: number): boolean => {
    if (!o.salas) return true;
    const qx = (x - o.ox) / o.lado;
    const qy = (y - o.oy) / o.lado;
    return o.salas.some(([sx, sy, w, h]) => qx >= sx && qx < sx + w && qy >= sy && qy < sy + h);
  };
  // Tom de cada laje, como no mapa de exemplo.
  const tom = new Map<string, number>();
  for (let y = 0; y < o.altura; y++)
    for (let x = 0; x < o.largura; x++) {
      let v: number;
      if (naSala(x, y)) {
        const chave = `${Math.floor((x - o.ox) / o.lado)},${Math.floor((y - o.oy) / o.lado)}`;
        if (!tom.has(chave)) tom.set(chave, 140 + r() * 30);
        v = tom.get(chave) ?? 150;
        if (!o.semGrid) {
          const fx = (((x - o.ox) % o.lado) + o.lado) % o.lado;
          const fy = (((y - o.oy) % o.lado) + o.lado) % o.lado;
          const k = o.forcaDaLinha ?? 1;
          if (fx < 1 || fy < 1) v += ((o.linhaClara ? 230 : 70) - v) * k;
        }
      } else v = 30;
      if (o.blocosJpeg) {
        const b = Math.floor(x / 8) * 7919 + Math.floor(y / 8) * 104729;
        v += ((Math.sin(b) * 10000) % 1) * o.blocosJpeg;
      }
      lum[y * o.largura + x] = v + (r() - 0.5) * ruido;
    }
  return lum;
}

/** Redução por média de área, como a do navegador ao desenhar a imagem menor. */
function reduzir(lum: Float32Array, w: number, h: number, nw: number, nh: number): Float32Array {
  const r = new Float32Array(nw * nh);
  const sx = w / nw;
  const sy = h / nh;
  for (let y = 0; y < nh; y++)
    for (let x = 0; x < nw; x++) {
      let soma = 0;
      let peso = 0;
      for (let yy = Math.floor(y * sy); yy < Math.min(h, Math.ceil((y + 1) * sy)); yy++)
        for (let xx = Math.floor(x * sx); xx < Math.min(w, Math.ceil((x + 1) * sx)); xx++) {
          const px = Math.min(xx + 1, (x + 1) * sx) - Math.max(xx, x * sx);
          const py = Math.min(yy + 1, (y + 1) * sy) - Math.max(yy, y * sy);
          soma += (lum[yy * w + xx] ?? 0) * px * py;
          peso += px * py;
        }
      r[y * nw + x] = soma / peso;
    }
  return r;
}

function confere(
  o: Opcoes,
  achado: ReturnType<typeof detectarGrid>,
  tolLado = 0.15,
  tolOrigem = 1.5,
): void {
  expect(achado).not.toBeNull();
  if (!achado) return;
  const { pxPorQuadrado, origemX, origemY } = achado.alinhamento;
  expect(Math.abs(pxPorQuadrado - o.lado)).toBeLessThan(tolLado);
  // A origem vale a menos de um múltiplo do lado.
  const erro = (a: number, b: number): number => {
    const d = (((a - b) % o.lado) + o.lado) % o.lado;
    return Math.min(d, o.lado - d);
  };
  expect(erro(origemX, o.ox)).toBeLessThan(tolOrigem);
  expect(erro(origemY, o.oy)).toBeLessThan(tolOrigem);
  expect(achado.confianca).toBeGreaterThanOrEqual(CONFIANCA_MINIMA);
}

describe('detectar o grid da imagem', () => {
  it('acha o grid do mapa de exemplo (48 px, deslocado, só dentro das salas)', () => {
    const o = {
      largura: 21 + 28 * 48,
      altura: 14 + 22 * 48,
      lado: 48,
      ox: 21,
      oy: 14,
      salas: EXEMPLO_AREAS,
    };
    confere(o, detectarGrid(imagem(o), o.largura, o.altura));
  });

  it('acha lado fracionário, como o de uma imagem reduzida', () => {
    const o = { largura: 900, altura: 700, lado: 37.4, ox: 11, oy: 29 };
    confere(o, detectarGrid(imagem(o), o.largura, o.altura), 0.1);
  });

  it('acha linhas claras sobre piso escuro', () => {
    const o = { largura: 800, altura: 600, lado: 60, ox: 5, oy: 42, linhaClara: true };
    confere(o, detectarGrid(imagem(o), o.largura, o.altura));
  });

  it('não confunde o lado com um múltiplo dele', () => {
    const o = { largura: 1000, altura: 800, lado: 25, ox: 3, oy: 17, ruido: 60 };
    confere(o, detectarGrid(imagem(o), o.largura, o.altura));
  });

  it('não inventa grid onde não há', () => {
    const o = { largura: 600, altura: 500, lado: 40, ox: 0, oy: 0, semGrid: true, ruido: 80 };
    const achado = detectarGrid(imagem(o), o.largura, o.altura);
    expect(achado === null || achado.confianca < CONFIANCA_MINIMA).toBe(true);
  });

  it('acha o grid do mapa de exemplo reduzido (linhas borradas e lado fracionário)', () => {
    for (const k of [0.73, 0.5]) {
      const grande = {
        largura: 21 + 28 * 48,
        altura: 14 + 22 * 48,
        lado: 48,
        ox: 21,
        oy: 14,
        salas: EXEMPLO_AREAS,
      };
      const lum = imagem(grande);
      const largura = Math.round(grande.largura * k);
      const altura = Math.round(grande.altura * k);
      const o = { largura, altura, lado: 48 * k, ox: 21 * k, oy: 14 * k };
      confere(
        o,
        detectarGrid(reduzir(lum, grande.largura, grande.altura, largura, altura), largura, altura),
        0.1,
      );
    }
  });

  it('não confunde os blocos da compressão JPEG com o grid', () => {
    for (const lado of [35.02, 48]) {
      const o = {
        largura: 1100,
        altura: 850,
        lado,
        ox: 15.3,
        oy: 10.2,
        salas: EXEMPLO_AREAS,
        forcaDaLinha: 0.4,
        blocosJpeg: 6,
        ruido: 10,
      };
      confere(o, detectarGrid(imagem(o), o.largura, o.altura), 0.1);
    }
  });

  it('não inventa grid em ruído puro', () => {
    const r = aleatorio(3);
    const lum = Float32Array.from({ length: 900 * 700 }, () => r() * 255);
    const achado = detectarGrid(lum, 900, 700);
    expect(achado === null || achado.confianca < CONFIANCA_MINIMA).toBe(true);
  });

  it('converte o alinhamento da imagem reduzida para a original', () => {
    expect(escalarAlinhamento({ pxPorQuadrado: 24, origemX: 10.5, origemY: 7 }, 2)).toEqual({
      pxPorQuadrado: 48,
      origemX: 21,
      origemY: 14,
    });
  });
});

describe('perfis por faixas', () => {
  it('dão o mesmo resultado que a imagem inteira', () => {
    const largura = 37;
    const altura = 23;
    const r = aleatorio(9);
    const rgba = new Uint8ClampedArray(largura * altura * 4).map(() => Math.floor(r() * 256));
    const lum = luminanciaRGBA(rgba, largura, altura);
    const inteiro = perfisDeBorda(lum, largura, altura);
    const faixas = novosPerfis(largura, altura);
    let anterior: Float32Array | null = null;
    for (let y0 = 0; y0 < altura; y0 += 5) {
      const linhas = Math.min(5, altura - y0);
      anterior = acumularFaixa(
        faixas,
        rgba.subarray(y0 * largura * 4, (y0 + linhas) * largura * 4),
        largura,
        y0,
        linhas,
        anterior,
      );
    }
    for (let i = 0; i < inteiro.x.length; i++)
      expect(faixas.x[i]).toBeCloseTo(inteiro.x[i] ?? 0, 2);
    for (let j = 0; j < inteiro.y.length; j++)
      expect(faixas.y[j]).toBeCloseTo(inteiro.y[j] ?? 0, 2);
  });
});

describe('refinar o grid marcado pelo mestre', () => {
  it('chega ao grid exato a partir de cliques imprecisos, mesmo com linhas fracas', () => {
    const o = {
      largura: 560,
      altura: 500,
      lado: 19.31,
      ox: 10.1,
      oy: 5.7,
      salas: EXEMPLO_AREAS,
      forcaDaLinha: 0.3,
      ruido: 8,
    };
    const perfis = perfisDeBorda(imagem(o), o.largura, o.altura);
    // [lado do chute, origem x, origem y]: um quadrado clicado com erro de 1 a 5 px, ou uma sala de 4 quadrados.
    const chutes: [number, number, number][] = [
      [20.5, 396, 44],
      [17.5, 398, 46],
      [24, 394, 42],
      [77.9 / 4, 12, 111],
    ];
    for (const [lado, ox, oy] of chutes) {
      const r = refinarGridPerto(perfis, { pxPorQuadrado: lado, origemX: ox, origemY: oy });
      expect(r).not.toBeNull();
      expect(Math.abs(r!.alinhamento.pxPorQuadrado - o.lado)).toBeLessThan(0.05);
      const erro = (a: number, b: number): number => {
        const d = (((a - b) % o.lado) + o.lado) % o.lado;
        return Math.min(d, o.lado - d);
      };
      expect(erro(r!.alinhamento.origemX, o.ox)).toBeLessThan(1);
      expect(erro(r!.alinhamento.origemY, o.oy)).toBeLessThan(1);
    }
  });

  it('recusa um chute pequeno demais', () => {
    const perfis = { x: new Float64Array(100), y: new Float64Array(100) };
    expect(refinarGridPerto(perfis, { pxPorQuadrado: 2, origemX: 0, origemY: 0 })).toBeNull();
  });
});
