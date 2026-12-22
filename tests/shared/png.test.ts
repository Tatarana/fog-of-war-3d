import { crc32 as crcZlib, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { codificarPng, crc32, deflarRaw, inflarRaw } from '../../src/shared/png';

function lerPedacos(png: Uint8Array): { tipo: string; dados: Uint8Array; crc: number }[] {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const saida = [];
  let pos = 8;
  while (pos < png.length) {
    const tam = v.getUint32(pos);
    const tipo = String.fromCharCode(...png.subarray(pos + 4, pos + 8));
    const dados = png.subarray(pos + 8, pos + 8 + tam);
    const crc = v.getUint32(pos + 8 + tam);
    // O CRC cobre tipo + dados.
    expect(crc32(png.subarray(pos + 4, pos + 8 + tam))).toBe(crc);
    expect(crcZlib(png.subarray(pos + 4, pos + 8 + tam))).toBe(crc);
    saida.push({ tipo, dados, crc });
    pos += 12 + tam;
  }
  return saida;
}

describe('png', () => {
  it('crc32 bate com o valor conhecido', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it('codifica um PNG RGBA válido', async () => {
    const w = 5;
    const h = 3;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 7 + 3) & 255;
    const png = await codificarPng(rgba, w, h);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pedacos = lerPedacos(png);
    expect(pedacos.map((p) => p.tipo)).toEqual(['IHDR', 'IDAT', 'IEND']);
    const ihdr = new DataView(pedacos[0].dados.buffer, pedacos[0].dados.byteOffset, 13);
    expect(ihdr.getUint32(0)).toBe(w);
    expect(ihdr.getUint32(4)).toBe(h);
    expect([...pedacos[0].dados.subarray(8)]).toEqual([8, 6, 0, 0, 0]);
    const bruto = new Uint8Array(inflateSync(pedacos[1].dados));
    expect(bruto.length).toBe((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) {
      const ini = y * (w * 4 + 1);
      expect(bruto[ini]).toBe(0);
      expect([...bruto.subarray(ini + 1, ini + 1 + w * 4)]).toEqual([
        ...rgba.subarray(y * w * 4, (y + 1) * w * 4),
      ]);
    }
  });

  it('recusa tamanho incompatível', async () => {
    await expect(codificarPng(new Uint8Array(10), 2, 2)).rejects.toThrow(/incompatível/);
  });

  it('deflarRaw e inflarRaw fazem a ida e volta', async () => {
    const dados = new Uint8Array(5000);
    for (let i = 0; i < dados.length; i++) dados[i] = (i >> 3) & 255;
    const comp = await deflarRaw(dados);
    expect(comp.length).toBeLessThan(dados.length);
    expect([...(await inflarRaw(comp))]).toEqual([...dados]);
  });
});

describe('PNG sem compressão', () => {
  it('gera um PNG válido (zlib stored) que o inflate lê de volta', async () => {
    const { codificarPng } = await import('../../src/shared/png');
    const { inflateSync } = await import('node:zlib');
    const L = 300;
    const A = 250; // mais de 64 KB: vários blocos
    const rgba = new Uint8Array(L * A * 4);
    for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 31) & 0xff;
    const png = await codificarPng(rgba, L, A, { comprimir: false });
    // IDAT começa depois da assinatura (8) e do IHDR (25).
    const v = new DataView(png.buffer, png.byteOffset);
    const tam = v.getUint32(33);
    const dados = inflateSync(png.subarray(41, 41 + tam));
    expect(dados.length).toBe((L * 4 + 1) * A);
    expect(dados[1 + 5]).toBe(rgba[5]);
    const t0 = performance.now();
    await codificarPng(new Uint8Array(536 * 536 * 4), 536, 536, { comprimir: false });
    console.log(`PNG 536×536 sem compressão: ${(performance.now() - t0).toFixed(1)} ms`);
  });
});
