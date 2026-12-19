import { describe, expect, it } from 'vitest';
import {
  CELULAS_POR_QUADRADO,
  EXEMPLO_AREAS,
  celulasDeRGBA,
  classificarPiso,
  exemplosAutomaticos,
  limparMascara,
  type ExemploDeLeitura,
} from '../../src/motor';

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

const PX = 4;
const LARGURA = 28;
const ALTURA = 22;

/** Imagem RGBA com as salas do exemplo: piso de lajes claras, rocha escura com granulado. */
function imagem(op: { tapete?: boolean } = {}): Uint8ClampedArray {
  const r = aleatorio(5);
  const w = LARGURA * CELULAS_POR_QUADRADO * PX;
  const h = ALTURA * CELULAS_POR_QUADRADO * PX;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const lado = CELULAS_POR_QUADRADO * PX;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const qx = x / lado;
      const qy = y / lado;
      const piso = EXEMPLO_AREAS.some(
        ([sx, sy, sw, sh]) => qx >= sx && qx < sx + sw && qy >= sy && qy < sy + sh,
      );
      let c: [number, number, number];
      if (piso) {
        const tom = 150 + ((Math.floor(qx) * 7 + Math.floor(qy) * 13) % 5) * 6 + (r() - 0.5) * 10;
        c = [tom, tom - 12, tom - 30];
        // Tapete vermelho na sala de baixo à esquerda.
        if (op.tapete && qx >= 3 && qx < 8 && qy >= 14 && qy < 19) c = [150 + r() * 10, 40, 40];
      } else {
        const v = 30 + (r() < 0.1 ? 40 : 0) + (r() - 0.5) * 16;
        c = [v, v, v + 4];
      }
      const k = (y * w + x) * 4;
      rgba[k] = c[0];
      rgba[k + 1] = c[1];
      rgba[k + 2] = c[2];
      rgba[k + 3] = 255;
    }
  return rgba;
}

function ehPiso(qx: number, qy: number): boolean {
  return EXEMPLO_AREAS.some(
    ([sx, sy, sw, sh]) => qx >= sx && qx < sx + sw && qy >= sy && qy < sy + sh,
  );
}

function acerto(mascara: Uint8Array): number {
  const colunas = LARGURA * CELULAS_POR_QUADRADO;
  let certos = 0;
  for (let i = 0; i < mascara.length; i++) {
    const cx = i % colunas;
    const cy = Math.floor(i / colunas);
    const esperado = ehPiso((cx + 0.5) / CELULAS_POR_QUADRADO, (cy + 0.5) / CELULAS_POR_QUADRADO);
    if ((mascara[i] === 1) === esperado) certos++;
  }
  return certos / mascara.length;
}

describe('separar piso e parede por exemplo', () => {
  const colunas = LARGURA * CELULAS_POR_QUADRADO;
  const linhas = ALTURA * CELULAS_POR_QUADRADO;

  it('com um clique em cada classe, acerta quase todas as células', () => {
    const c = celulasDeRGBA(imagem(), colunas, linhas, PX, 0, 0);
    const exemplos: ExemploDeLeitura[] = [
      { classe: 'piso', x: 5, y: 4 },
      { classe: 'parede', x: 13, y: 12 },
    ];
    const m = classificarPiso(c, exemplos);
    expect(m).not.toBeNull();
    expect(acerto(m as Uint8Array)).toBeGreaterThan(0.99);
  });

  it('sem exemplo das duas classes, não classifica', () => {
    const c = celulasDeRGBA(imagem(), colunas, linhas, PX, 0, 0);
    expect(classificarPiso(c, [{ classe: 'piso', x: 5, y: 4 }])).toBeNull();
  });

  it('um piso diferente (tapete) precisa de um exemplo próprio', () => {
    const c = celulasDeRGBA(imagem({ tapete: true }), colunas, linhas, PX, 0, 0);
    const base: ExemploDeLeitura[] = [
      { classe: 'piso', x: 5, y: 4 },
      { classe: 'parede', x: 13, y: 12 },
    ];
    const sem = classificarPiso(c, base) as Uint8Array;
    const com = classificarPiso(c, [...base, { classe: 'piso', x: 5, y: 16 }]) as Uint8Array;
    expect(acerto(com)).toBeGreaterThan(0.99);
    expect(acerto(com)).toBeGreaterThan(acerto(sem));
  });

  it('sem cliques: escolhe exemplos sozinho e acerta a separação', () => {
    const c = celulasDeRGBA(imagem(), colunas, linhas, PX, 0, 0);
    const exemplos = exemplosAutomaticos(c);
    expect(exemplos).not.toBeNull();
    for (const e of exemplos ?? []) expect(ehPiso(e.x, e.y)).toBe(e.classe === 'piso');
    const m = classificarPiso(c, exemplos ?? []) as Uint8Array;
    expect(acerto(m)).toBeGreaterThan(0.99);
  });

  it('sem cliques: acerta mesmo quando a grade passa da borda da imagem', () => {
    // Uma célula de margem transparente em volta, como quando a origem do grid não cai no canto da imagem.
    const w = colunas * PX;
    const h = linhas * PX;
    const original = imagem();
    const larga = new Uint8ClampedArray((w + 2 * PX) * (h + 2 * PX) * 4);
    for (let y = 0; y < h; y++)
      larga.set(original.subarray(y * w * 4, (y + 1) * w * 4), ((y + PX) * (w + 2 * PX) + PX) * 4);
    const c = celulasDeRGBA(
      larga,
      colunas + 2,
      linhas + 2,
      PX,
      -1 / CELULAS_POR_QUADRADO,
      -1 / CELULAS_POR_QUADRADO,
    );
    const exemplos = exemplosAutomaticos(c);
    expect(exemplos).not.toBeNull();
    for (const e of exemplos ?? []) expect(ehPiso(e.x, e.y)).toBe(e.classe === 'piso');
  });

  it('sem cliques, um piso de outra cor (tapete) pode ficar de fora: o mestre completa com um clique', () => {
    const c = celulasDeRGBA(imagem({ tapete: true }), colunas, linhas, PX, 0, 0);
    const exemplos = exemplosAutomaticos(c) ?? [];
    const sem = acerto(classificarPiso(c, exemplos) as Uint8Array);
    const com = acerto(
      classificarPiso(c, [...exemplos, { classe: 'piso', x: 5, y: 16 }]) as Uint8Array,
    );
    expect(sem).toBeGreaterThan(0.95);
    expect(com).toBeGreaterThan(0.99);
  });

  it('sem cliques: imagem de um tom só não tem leitura automática', () => {
    const rgba = new Uint8ClampedArray(colunas * PX * linhas * PX * 4);
    const r = aleatorio(2);
    for (let k = 0; k < rgba.length; k += 4) {
      const v = 120 + r() * 20;
      rgba[k] = v;
      rgba[k + 1] = v;
      rgba[k + 2] = v;
      rgba[k + 3] = 255;
    }
    expect(exemplosAutomaticos(celulasDeRGBA(rgba, colunas, linhas, PX, 0, 0))).toBeNull();
  });

  it('células fora da imagem (transparentes) ficam fora do piso', () => {
    const rgba = imagem();
    for (let k = 3; k < rgba.length; k += 4) rgba[k] = 0;
    const c = celulasDeRGBA(rgba, colunas, linhas, PX, 0, 0);
    expect(c.dentro.every((v) => v === 0)).toBe(true);
  });
});

describe('limpar a máscara', () => {
  it('tira pontos isolados e mantém os cantos das salas', () => {
    const colunas = 10;
    const linhas = 8;
    const m = new Uint8Array(colunas * linhas);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 7; x++) m[y * colunas + x] = 1;
    m[0 * colunas + 9] = 1; // sujeira
    m[3 * colunas + 4] = 0; // buraco
    const r = limparMascara(m, colunas, linhas);
    expect(r[0 * colunas + 9]).toBe(0);
    expect(r[3 * colunas + 4]).toBe(1);
    for (const [x, y] of [
      [2, 2],
      [6, 2],
      [2, 5],
      [6, 5],
    ] as const)
      expect(r[y * colunas + x]).toBe(1);
    expect(r[1 * colunas + 2]).toBe(0);
  });
});
