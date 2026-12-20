import { describe, expect, it } from 'vitest';
import {
  MensagemInvalida,
  codificarFotos,
  codificarImagens,
  decodificarBinario,
  decodificarImagens,
} from '../../src/shared/ao-vivo';
import { VERSAO_PROTOCOLO, type MensagemDoMestre } from '../../src/shared/protocolo';

type Imagens = Extract<MensagemDoMestre, { tipo: 'imagens' }>;

function mensagem(piso: Blob | null): Imagens {
  const w = 40;
  const h = 30;
  const masc = (f: (i: number) => number): Uint8Array =>
    Uint8Array.from({ length: w * h }, (_, i) => f(i));
  return {
    tipo: 'imagens',
    versao: VERSAO_PROTOCOLO,
    seq: 7,
    imagens: {
      area: { x0: 1, y0: 2, x1: 3, y1: 4.5 },
      piso,
      mascaras: {
        largura: w,
        altura: h,
        cobertura: masc((i) => (i % w < 20 ? 0 : 255)),
        visao: masc((i) => i % 256),
        escuridao: masc(() => 158),
      },
    },
  };
}

describe('imagens pela rede', () => {
  it('ida e volta, com o piso', async () => {
    const piso = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'image/webp' });
    const m = mensagem(piso);
    const dados = await codificarImagens(m, true);
    const r = await decodificarImagens(dados, null);
    expect(r.seq).toBe(7);
    expect(r.imagens?.area).toEqual(m.imagens?.area);
    expect(r.imagens?.mascaras.visao).toEqual(m.imagens?.mascaras.visao);
    expect(r.imagens?.mascaras.cobertura).toEqual(m.imagens?.mascaras.cobertura);
    expect(r.imagens?.piso?.type).toBe('image/webp');
    expect(new Uint8Array(await r.imagens!.piso!.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4, 5]),
    );
  });

  it('sem mandar o piso, usa o anterior; as máscaras vão comprimidas', async () => {
    const anterior = new Blob([new Uint8Array([9])], { type: 'image/png' });
    const m = mensagem(new Blob([new Uint8Array(5000)], { type: 'image/webp' }));
    const dados = await codificarImagens(m, false);
    expect(dados.byteLength).toBeLessThan(40 * 30); // as três máscaras juntas, menores que uma crua
    const r = await decodificarImagens(dados, anterior);
    expect(r.imagens?.piso).toBe(anterior);
    expect(r.imagens?.mascaras.escuridao[5]).toBe(158);
  });

  it('nada descoberto e mensagens estragadas', async () => {
    const vazia = await codificarImagens(
      { tipo: 'imagens', versao: VERSAO_PROTOCOLO, seq: 1, imagens: null },
      true,
    );
    expect((await decodificarImagens(vazia, null)).imagens).toBeNull();
    await expect(decodificarImagens(new ArrayBuffer(3), null)).rejects.toBeInstanceOf(
      MensagemInvalida,
    );
    const cortada = (await codificarImagens(mensagem(null), true)).slice(0, 60);
    await expect(decodificarImagens(cortada, null)).rejects.toBeInstanceOf(MensagemInvalida);
  });

  it('fotos das miniaturas, em binário', async () => {
    const hash = 'c'.repeat(64);
    const dados = await codificarFotos({
      tipo: 'fotos',
      versao: VERSAO_PROTOCOLO,
      fotos: [{ hash, foto: new Blob([new Uint8Array([7, 8])], { type: 'image/webp' }) }],
    });
    const m = await decodificarBinario(dados, null);
    expect(m.tipo).toBe('fotos');
    if (m.tipo !== 'fotos') return;
    expect(m.fotos[0]?.hash).toBe(hash);
    expect(m.fotos[0]?.foto.type).toBe('image/webp');
    expect([...new Uint8Array(await m.fotos[0]!.foto.arrayBuffer())]).toEqual([7, 8]);
  });
});
