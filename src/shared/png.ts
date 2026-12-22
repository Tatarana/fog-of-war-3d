/**
 * Codificação de PNG e compressão de pedaços brutos, só com Web APIs (CompressionStream), para rodar
 * no Worker e no Node. Sem dependências.
 */

const ASSINATURA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Tabela do CRC32, calculada uma vez. */
const TABELA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC32 (o mesmo do PNG e do zlib). */
export function crc32(bytes: Uint8Array): number {
  return (crcContinuar(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
}

function crcContinuar(crc: number, bytes: Uint8Array): number {
  let c = crc;
  for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return c >>> 0;
}

async function comprimir(
  bytes: Uint8Array,
  formato: 'deflate' | 'deflate-raw',
): Promise<Uint8Array> {
  const fluxo = new CompressionStream(formato);
  const escritor = fluxo.writable.getWriter();
  // Não esperar a escrita antes de ler: o fluxo só avança com alguém consumindo.
  void escritor.write(bytes as Uint8Array<ArrayBuffer>).catch(() => {});
  void escritor.close().catch(() => {});
  return new Uint8Array(await new Response(fluxo.readable).arrayBuffer());
}

async function descomprimir(bytes: Uint8Array, formato: 'deflate-raw'): Promise<Uint8Array> {
  const fluxo = new DecompressionStream(formato);
  const escritor = fluxo.writable.getWriter();
  void escritor.write(bytes as Uint8Array<ArrayBuffer>).catch(() => {});
  void escritor.close().catch(() => {});
  return new Uint8Array(await new Response(fluxo.readable).arrayBuffer());
}

/**
 * zlib sem compressão (blocos "stored"): quase não gasta CPU, ao custo de um arquivo do tamanho dos pixels.
 * Serve ao Worker, que tem pouco tempo de CPU por pedido.
 */
function zlibSemCompressao(bytes: Uint8Array): Uint8Array {
  const BLOCO = 65535;
  const nBlocos = Math.max(1, Math.ceil(bytes.length / BLOCO));
  const saida = new Uint8Array(2 + nBlocos * 5 + bytes.length + 4);
  saida[0] = 0x78;
  saida[1] = 0x01;
  let pos = 2;
  for (let b = 0; b < nBlocos; b++) {
    const ini = b * BLOCO;
    const n = Math.min(BLOCO, bytes.length - ini);
    saida[pos] = b === nBlocos - 1 ? 1 : 0;
    saida[pos + 1] = n & 0xff;
    saida[pos + 2] = n >>> 8;
    saida[pos + 3] = ~n & 0xff;
    saida[pos + 4] = (~n >>> 8) & 0xff;
    saida.set(bytes.subarray(ini, ini + n), pos + 5);
    pos += 5 + n;
  }
  // Adler-32, somando em lotes para não estourar.
  let a = 1;
  let c = 0;
  for (let i = 0; i < bytes.length;) {
    const fim = Math.min(bytes.length, i + 5552);
    for (; i < fim; i++) {
      a += bytes[i]!;
      c += a;
    }
    a %= 65521;
    c %= 65521;
  }
  new DataView(saida.buffer).setUint32(pos, ((c << 16) | a) >>> 0, false);
  return saida;
}

/** Comprime em deflate bruto (sem cabeçalho zlib). */
export function deflarRaw(bytes: Uint8Array): Promise<Uint8Array> {
  return comprimir(bytes, 'deflate-raw');
}

/** Descomprime deflate bruto. */
export function inflarRaw(bytes: Uint8Array): Promise<Uint8Array> {
  return descomprimir(bytes, 'deflate-raw');
}

function escreverUint32(v: DataView, pos: number, valor: number): void {
  v.setUint32(pos, valor >>> 0, false);
}

/** Monta um pedaço do PNG: tamanho + tipo + dados + CRC. */
function pedaco(tipo: string, dados: Uint8Array): Uint8Array {
  const saida = new Uint8Array(12 + dados.length);
  const v = new DataView(saida.buffer);
  escreverUint32(v, 0, dados.length);
  saida[4] = tipo.charCodeAt(0);
  saida[5] = tipo.charCodeAt(1);
  saida[6] = tipo.charCodeAt(2);
  saida[7] = tipo.charCodeAt(3);
  saida.set(dados, 8);
  escreverUint32(v, 8 + dados.length, crc32(saida.subarray(4, 8 + dados.length)));
  return saida;
}

/** PNG RGBA de 8 bits (tipo de cor 6), filtro 0 em todas as linhas, um único IDAT. */
export async function codificarPng(
  rgba: Uint8Array,
  largura: number,
  altura: number,
  opcoes: { comprimir?: boolean } = {},
): Promise<Uint8Array> {
  if (!Number.isInteger(largura) || !Number.isInteger(altura) || largura < 1 || altura < 1) {
    throw new Error(`Dimensões inválidas para o PNG: ${largura}x${altura}.`);
  }
  if (rgba.length !== largura * altura * 4) {
    throw new Error(
      `Tamanho dos pixels incompatível: esperado ${largura * altura * 4} bytes, recebido ${rgba.length}.`,
    );
  }
  const linha = largura * 4;
  const bruto = new Uint8Array((linha + 1) * altura);
  for (let y = 0; y < altura; y++) {
    // O byte de filtro (0) já está zerado.
    bruto.set(rgba.subarray(y * linha, (y + 1) * linha), y * (linha + 1) + 1);
  }
  const idat =
    opcoes.comprimir === false ? zlibSemCompressao(bruto) : await comprimir(bruto, 'deflate');

  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  escreverUint32(v, 0, largura);
  escreverUint32(v, 4, altura);
  ihdr[8] = 8; // profundidade
  ihdr[9] = 6; // RGBA
  // compressão, filtro e entrelaçamento: 0

  const partes = [
    ASSINATURA,
    pedaco('IHDR', ihdr),
    pedaco('IDAT', idat),
    pedaco('IEND', new Uint8Array(0)),
  ];
  let total = 0;
  for (const p of partes) total += p.length;
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) {
    saida.set(p, pos);
    pos += p.length;
  }
  return saida;
}
