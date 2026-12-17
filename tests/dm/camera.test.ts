import { describe, expect, it } from 'vitest';
import {
  AZIMUTE_INICIAL,
  ELEVACAO_CIMA,
  ELEVACAO_ISOMETRICA,
  PASSO_DE_GIRO,
  anguloMaisProximo,
  azimuteAoTrocarDeVista,
  azimuteNoPasso,
  indiceDoGiro,
  cimaDaCamera,
  interpolar,
  limitarZoom,
  posicaoDaCamera,
  type EstadoCamera,
} from '../../src/dm/camera';

const base: EstadoCamera = {
  alvoX: 10,
  alvoZ: 5,
  azimute: AZIMUTE_INICIAL,
  elevacao: ELEVACAO_ISOMETRICA,
  zoom: 1,
};

const dot = (a: number[], b: number[]): number => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0);

describe('posicaoDaCamera', () => {
  it('fica à distância pedida do alvo', () => {
    const [x, y, z] = posicaoDaCamera(base, 50);
    expect(Math.hypot(x - 10, y, z - 5)).toBeCloseTo(50);
  });

  it('na isométrica, a altura e o afastamento horizontal seguem a inclinação de 35,26°', () => {
    const [x, y, z] = posicaoDaCamera(base, 1);
    expect(y / Math.hypot(x - 10, z - 5)).toBeCloseTo(1 / Math.SQRT2);
  });

  it('na vista de cima, fica praticamente sobre o alvo', () => {
    const [x, , z] = posicaoDaCamera({ ...base, elevacao: ELEVACAO_CIMA }, 50);
    expect(x).toBeCloseTo(10, 2);
    expect(z).toBeCloseTo(5, 2);
  });
});

describe('cimaDaCamera', () => {
  it('é perpendicular à direção do olhar e unitário', () => {
    for (const elevacao of [ELEVACAO_ISOMETRICA, ELEVACAO_CIMA]) {
      const e = { ...base, elevacao };
      const [x, y, z] = posicaoDaCamera(e, 1);
      const olhar = [10 - x, -y, 5 - z];
      const cima = cimaDaCamera(e);
      expect(dot(olhar, cima)).toBeCloseTo(0);
      expect(Math.hypot(...cima)).toBeCloseTo(1);
    }
  });

  it('na vista de cima sem giro, o topo da tela é o topo da imagem (−Z)', () => {
    const cima = cimaDaCamera({ ...base, azimute: 0, elevacao: ELEVACAO_CIMA });
    expect(cima[2]).toBeCloseTo(-1, 3);
  });
});

describe('giro', () => {
  it('anguloMaisProximo gira pelo caminho curto', () => {
    expect(anguloMaisProximo(0.1, 2 * Math.PI - 0.1)).toBeCloseTo(-0.1);
    expect(anguloMaisProximo(3, -3)).toBeCloseTo(2 * Math.PI - 3);
  });

  it('azimuteNoPasso arredonda para os quatro cantos', () => {
    expect(azimuteNoPasso(AZIMUTE_INICIAL + 0.3)).toBeCloseTo(AZIMUTE_INICIAL);
    expect(azimuteNoPasso(AZIMUTE_INICIAL + PASSO_DE_GIRO - 0.2)).toBeCloseTo(
      AZIMUTE_INICIAL + PASSO_DE_GIRO,
    );
  });
});

describe('troca de vista', () => {
  it('a vista de cima deixa o grid reto e mantém o giro', () => {
    for (let k = 0; k < 4; k++) {
      const iso = AZIMUTE_INICIAL + k * PASSO_DE_GIRO;
      const cima = azimuteAoTrocarDeVista(iso, 'isometrica', 'cima');
      expect(cima).toBeCloseTo(k * PASSO_DE_GIRO);
      expect(indiceDoGiro(cima, 'cima')).toBe(k);
      expect(azimuteAoTrocarDeVista(cima, 'cima', 'isometrica')).toBeCloseTo(iso);
    }
  });
});

describe('interpolar', () => {
  it('começa no estado inicial e termina no final', () => {
    const fim = { ...base, alvoX: 20, azimute: base.azimute + PASSO_DE_GIRO, zoom: 4 };
    expect(interpolar(base, fim, 0)).toEqual(base);
    const ultimo = interpolar(base, fim, 1);
    expect(ultimo.alvoX).toBeCloseTo(20);
    expect(ultimo.zoom).toBeCloseTo(4);
  });

  it('no meio do caminho, o zoom é a média geométrica', () => {
    expect(interpolar(base, { ...base, zoom: 4 }, 0.5).zoom).toBeCloseTo(2);
  });
});

describe('limitarZoom', () => {
  it('mantém o zoom dentro dos limites', () => {
    expect(limitarZoom(0.0001)).toBeGreaterThan(0);
    expect(limitarZoom(1000)).toBeLessThan(1000);
    expect(limitarZoom(1)).toBe(1);
  });
});
