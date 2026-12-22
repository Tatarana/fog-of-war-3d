import { describe, expect, it } from 'vitest';
import { codificarPng } from '../../src/shared/png';
import {
  contorno,
  disco,
  larguraDoTexto,
  linha,
  preencherRetangulo,
  texto,
  type Cor,
  type Imagem,
} from '../../src/shared/raster';

function nova(l: number, a: number, base = 255): Imagem {
  const rgba = new Uint8Array(l * a * 4).fill(base);
  return { largura: l, altura: a, rgba };
}

function px(img: Imagem, x: number, y: number): number[] {
  const i = (y * img.largura + x) * 4;
  return [...img.rgba.subarray(i, i + 4)];
}

const PRETO: Cor = [0, 0, 0, 255];

describe('raster', () => {
  it('preenche o retângulo [x0,x1)×[y0,y1)', () => {
    const img = nova(10, 10);
    preencherRetangulo(img, 2, 3, 5, 6, [255, 0, 0, 255]);
    expect(px(img, 2, 3)).toEqual([255, 0, 0, 255]);
    expect(px(img, 4, 5)).toEqual([255, 0, 0, 255]);
    expect(px(img, 5, 5)).toEqual([255, 255, 255, 255]);
    expect(px(img, 4, 6)).toEqual([255, 255, 255, 255]);
    expect(px(img, 1, 3)).toEqual([255, 255, 255, 255]);
  });

  it('mistura com alfa 128 dando o valor do meio', () => {
    const img = nova(2, 2);
    preencherRetangulo(img, 0, 0, 2, 2, [0, 0, 0, 128]);
    const [r, g, b, a] = px(img, 0, 0);
    expect(Math.abs(r - 127)).toBeLessThanOrEqual(1);
    expect(g).toBe(r);
    expect(b).toBe(r);
    expect(a).toBe(255);
  });

  it('não lança com desenhos fora dos limites', () => {
    const img = nova(8, 8);
    expect(() => {
      preencherRetangulo(img, -20, -20, 100, 100, [1, 2, 3, 100]);
      preencherRetangulo(img, 50, 50, 60, 60, PRETO);
      linha(img, -50, -50, 200, 300, 3, PRETO);
      linha(img, 100, 100, 200, 200, 3, PRETO);
      contorno(img, -5, -5, 20, 20, 2, PRETO);
      disco(img, -10, 4, 30, PRETO);
      disco(img, 500, 500, 3, PRETO);
      texto(img, -30, -3, 'Fora', 2, PRETO, [255, 255, 255, 255]);
      texto(img, 6, 6, 'Fora', 3, PRETO);
    }).not.toThrow();
  });

  it('linha horizontal e vertical cobrem a espessura', () => {
    const img = nova(20, 20);
    linha(img, 2, 10, 18, 10, 4, PRETO);
    expect(px(img, 10, 7)).toEqual([255, 255, 255, 255]);
    expect(px(img, 10, 8)).toEqual([0, 0, 0, 255]);
    expect(px(img, 10, 10)).toEqual([0, 0, 0, 255]);
    expect(px(img, 10, 11)).toEqual([0, 0, 0, 255]);
    expect(px(img, 10, 12)).toEqual([255, 255, 255, 255]);
    const v = nova(20, 20);
    linha(v, 10, 2, 10, 18, 2, PRETO);
    expect(px(v, 9, 10)).toEqual([0, 0, 0, 255]);
    expect(px(v, 10, 10)).toEqual([0, 0, 0, 255]);
    expect(px(v, 8, 10)).toEqual([255, 255, 255, 255]);
  });

  it('linha de comprimento zero não quebra', () => {
    const img = nova(10, 10);
    linha(img, 5, 5, 5, 5, 4, PRETO);
    expect(px(img, 5, 5)).toEqual([0, 0, 0, 255]);
  });

  it('contorno pinta as bordas e deixa o miolo', () => {
    const img = nova(20, 20);
    contorno(img, 4, 4, 15, 15, 2, PRETO);
    expect(px(img, 4, 8)).toEqual([0, 0, 0, 255]);
    expect(px(img, 8, 15)).toEqual([0, 0, 0, 255]);
    expect(px(img, 9, 9)).toEqual([255, 255, 255, 255]);
  });

  it('disco pinta o centro e não o canto', () => {
    const img = nova(21, 21);
    disco(img, 10.5, 10.5, 5, PRETO);
    expect(px(img, 10, 10)).toEqual([0, 0, 0, 255]);
    expect(px(img, 14, 10)).toEqual([0, 0, 0, 255]);
    expect(px(img, 14, 14)).toEqual([255, 255, 255, 255]);
    expect(px(img, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it('texto desenha pixels do glifo e mede a largura', () => {
    expect(larguraDoTexto('AB', 2)).toBe(22);
    expect(larguraDoTexto('', 2)).toBe(0);
    const img = nova(30, 12);
    texto(img, 1, 1, 'I', 1, PRETO);
    // 'I' = 0x0e,0x04,...: topo cobre colunas 1..3; coluna 2 vai até a linha 6.
    expect(px(img, 1 + 1, 1)).toEqual([0, 0, 0, 255]);
    expect(px(img, 1 + 0, 1)).toEqual([255, 255, 255, 255]);
    expect(px(img, 1 + 2, 1 + 3)).toEqual([0, 0, 0, 255]);
    expect(px(img, 1 + 1, 1 + 3)).toEqual([255, 255, 255, 255]);
  });

  it('texto com acento usa a letra base e desconhecido vira ?', () => {
    const a = nova(40, 12);
    const b = nova(40, 12);
    texto(a, 1, 1, 'Café', 1, PRETO);
    texto(b, 1, 1, 'CAFE', 1, PRETO);
    expect([...a.rgba]).toEqual([...b.rgba]);
    const c = nova(40, 12);
    const d = nova(40, 12);
    texto(c, 1, 1, '*', 1, PRETO);
    texto(d, 1, 1, '?', 1, PRETO);
    expect([...c.rgba]).toEqual([...d.rgba]);
  });

  it('texto com fundo preenche a caixa com margem', () => {
    const img = nova(30, 14);
    texto(img, 4, 4, 'I', 1, PRETO, [255, 0, 0, 255]);
    expect(px(img, 3, 3)).toEqual([255, 0, 0, 255]);
    expect(px(img, 4 + 5, 4 + 7)).toEqual([255, 0, 0, 255]);
    expect(px(img, 4 + 6 + 1, 4)).toEqual([255, 255, 255, 255]);
  });

  it('desempenho aproximado: 640x640 com retângulos, linhas, textos e PNG', async () => {
    const img = nova(640, 640);
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) {
      preencherRetangulo(
        img,
        (i * 37) % 590,
        (i * 53) % 590,
        48 + ((i * 37) % 590),
        48 + ((i * 53) % 590),
        [40, 120, 200, 90],
      );
    }
    const t1 = performance.now();
    for (let i = 0; i < 150; i++) {
      const x = (i * 41) % 540;
      const y = (i * 29) % 540;
      linha(img, x, y, x + 70, y + 70, 4, [0, 0, 0, 255]);
    }
    const t2 = performance.now();
    for (let i = 0; i < 40; i++) {
      texto(
        img,
        (i * 13) % 500,
        (i * 17) % 600,
        `Sala ${i}`,
        2,
        [255, 255, 255, 255],
        [0, 0, 0, 160],
      );
    }
    const t3 = performance.now();
    const png = await codificarPng(img.rgba, img.largura, img.altura);
    const t4 = performance.now();
    console.log(
      `[desempenho] retangulos=${(t1 - t0).toFixed(1)}ms linhas=${(t2 - t1).toFixed(1)}ms ` +
        `textos=${(t3 - t2).toFixed(1)}ms png=${(t4 - t3).toFixed(1)}ms total=${(t4 - t0).toFixed(1)}ms ` +
        `(${png.length} bytes)`,
    );
    expect(t4 - t0).toBeLessThan(2000);
  });
});
