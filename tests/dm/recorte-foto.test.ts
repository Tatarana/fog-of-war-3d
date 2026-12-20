import { describe, expect, it } from 'vitest';
import { mascaraDaFigura } from '../../src/dm/recorte-foto';

/** Foto 7×5 de fundo branco com uma figura escura no meio, que tem um "olho" branco no centro. */
function foto(): ImageData {
  const w = 7;
  const h = 5;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 1; y <= 3; y++)
    for (let x = 2; x <= 4; x++) {
      if (x === 3 && y === 2) continue; // o olho fica branco
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 40;
    }
  return { width: w, height: h, data, colorSpace: 'srgb' } as ImageData;
}

describe('recorte da foto', () => {
  it('tira só o fundo ligado à borda', () => {
    const m = mascaraDaFigura(foto(), 45);
    const em = (x: number, y: number): number => m[y * 7 + x]!;
    expect(em(0, 0)).toBe(0);
    expect(em(6, 4)).toBe(0);
    expect(em(2, 1)).toBe(255);
    // O branco do olho não encosta na borda: continua na figura.
    expect(em(3, 2)).toBe(255);
  });

  it('com tolerância zero, nada sai', () => {
    expect(mascaraDaFigura(foto(), 0).every((v) => v === 255)).toBe(true);
  });
});
