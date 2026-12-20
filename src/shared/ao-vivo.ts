/**
 * Sala ao vivo (etapa 4): as mesmas mensagens da TV (`protocolo.ts`), agora pela rede, até o notebook de
 * jogador. Este arquivo cuida do que muda com a rede: o formato no fio e os avisos da sala.
 *
 * - `cena`, `camera` e `fim` vão como texto JSON.
 * - `imagens` vai em binário: "FOG4" + uint32 (tamanho do cabeçalho JSON) + cabeçalho + pedaços. As três
 *   máscaras vão comprimidas (deflate), e o piso só vai quando muda: senão o cabeçalho diz que é o mesmo
 *   da última vez.
 */
import type { ImagensJogadores, MensagemDoMestre } from './protocolo';

export const PING = 'ping';
export const PONG = 'pong';

/** Limite de uma mensagem da sala (a imagem do piso recortada cabe com folga). */
export const TAMANHO_MAX_MENSAGEM_AO_VIVO = 16 * 1024 * 1024;

/** Subprotocolo do WebSocket do notebook; o token da tela vai como segundo item. */
export const SUBPROTOCOLO_TELA = 'fog3d';

/** O que a sala diz ao mestre. */
export interface AvisoDaSala {
  tipo: 'presenca';
  telas: number;
  mestres: number;
  /** Um notebook acabou de entrar: mandar cena, imagens e câmera de novo. */
  pedirTudo: boolean;
}

const MAGICA = 'FOG4';

interface Cabecalho {
  tipo: 'imagens';
  versao: number;
  seq: number;
  /** Sem imagens: nada descoberto ainda. */
  vazio?: true;
  area?: ImagensJogadores['area'];
  largura?: number;
  altura?: number;
  /** Tipo do piso; `null` = sem piso; ausente = o mesmo da mensagem anterior. */
  piso?: string | null;
  /** Tamanho de cada pedaço, na ordem: piso (se veio), cobertura, visão, escuridão. */
  tamanhos?: number[];
}

async function transformar(
  bytes: Uint8Array,
  t: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const saida = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(t);
  return new Uint8Array(await new Response(saida).arrayBuffer());
}

const comprimir = (b: Uint8Array): Promise<Uint8Array> =>
  transformar(b, new CompressionStream('deflate-raw'));
const descomprimir = (b: Uint8Array): Promise<Uint8Array> =>
  transformar(b, new DecompressionStream('deflate-raw'));

/**
 * Monta a mensagem de imagens para a rede. `mandarPiso = false` omite o piso (o notebook usa o último que
 * recebeu).
 */
export async function codificarImagens(
  m: Extract<MensagemDoMestre, { tipo: 'imagens' }>,
  mandarPiso: boolean,
): Promise<ArrayBuffer> {
  const cab: Cabecalho = { tipo: 'imagens', versao: m.versao, seq: m.seq };
  const pedacos: Uint8Array[] = [];
  const im = m.imagens;
  if (!im) cab.vazio = true;
  else {
    cab.area = im.area;
    cab.largura = im.mascaras.largura;
    cab.altura = im.mascaras.altura;
    if (mandarPiso) {
      cab.piso = im.piso ? im.piso.type || 'image/webp' : null;
      if (im.piso) pedacos.push(new Uint8Array(await im.piso.arrayBuffer()));
    }
    for (const mascara of [im.mascaras.cobertura, im.mascaras.visao, im.mascaras.escuridao])
      pedacos.push(await comprimir(mascara));
    cab.tamanhos = pedacos.map((p) => p.byteLength);
  }
  const json = new TextEncoder().encode(JSON.stringify(cab));
  const total = 8 + json.byteLength + pedacos.reduce((s, p) => s + p.byteLength, 0);
  const saida = new Uint8Array(total);
  saida.set(new TextEncoder().encode(MAGICA), 0);
  new DataView(saida.buffer).setUint32(4, json.byteLength);
  saida.set(json, 8);
  let pos = 8 + json.byteLength;
  for (const p of pedacos) {
    saida.set(p, pos);
    pos += p.byteLength;
  }
  return saida.buffer;
}

export class MensagemInvalida extends Error {}

/**
 * Lê a mensagem de imagens. `pisoAnterior` é o último piso recebido, usado quando a mensagem diz que o
 * piso não mudou.
 */
export async function decodificarImagens(
  dados: ArrayBuffer,
  pisoAnterior: Blob | null,
): Promise<Extract<MensagemDoMestre, { tipo: 'imagens' }>> {
  const b = new Uint8Array(dados);
  if (b.byteLength < 8 || new TextDecoder().decode(b.subarray(0, 4)) !== MAGICA)
    throw new MensagemInvalida('Mensagem desconhecida.');
  const n = new DataView(dados).getUint32(4);
  if (8 + n > b.byteLength) throw new MensagemInvalida('Cabeçalho cortado.');
  let cab: Cabecalho;
  try {
    cab = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))) as Cabecalho;
  } catch {
    throw new MensagemInvalida('Cabeçalho inválido.');
  }
  if (cab.tipo !== 'imagens') throw new MensagemInvalida('Tipo inesperado.');
  if (cab.vazio) return { tipo: 'imagens', versao: cab.versao, seq: cab.seq, imagens: null };
  const { area, largura, altura, tamanhos } = cab;
  if (!area || !largura || !altura || !Array.isArray(tamanhos))
    throw new MensagemInvalida('Imagens incompletas.');
  let pos = 8 + n;
  const pedacos = tamanhos.map((t) => {
    if (!Number.isInteger(t) || t < 0 || pos + t > b.byteLength)
      throw new MensagemInvalida('Pedaço cortado.');
    const p = b.slice(pos, pos + t);
    pos += t;
    return p;
  });
  let piso: Blob | null = pisoAnterior;
  if (cab.piso !== undefined) {
    const p = cab.piso ? pedacos.shift() : undefined;
    piso = p && cab.piso ? new Blob([new Uint8Array(p)], { type: cab.piso }) : null;
  }
  if (pedacos.length !== 3) throw new MensagemInvalida('Máscaras incompletas.');
  const [cobertura, visao, escuridao] = await Promise.all(pedacos.map(descomprimir));
  const esperado = largura * altura;
  if ([cobertura, visao, escuridao].some((m) => m?.byteLength !== esperado))
    throw new MensagemInvalida('Máscara com tamanho errado.');
  return {
    tipo: 'imagens',
    versao: cab.versao,
    seq: cab.seq,
    imagens: {
      area,
      piso,
      mascaras: { largura, altura, cobertura: cobertura!, visao: visao!, escuridao: escuridao! },
    },
  };
}

const MAGICA_FOTOS = 'FOTO';
const HASH_VALIDO = /^[0-9a-f]{64}$/;
const TIPOS_DE_FOTO = new Set(['image/webp', 'image/png']);

/** Fotos das miniaturas em binário: "FOTO" + uint32 + cabeçalho JSON + as fotos, em ordem. */
export async function codificarFotos(
  m: Extract<MensagemDoMestre, { tipo: 'fotos' }>,
): Promise<ArrayBuffer> {
  const bytes = await Promise.all(
    m.fotos.map(async (f) => new Uint8Array(await f.foto.arrayBuffer())),
  );
  const cab = {
    tipo: 'fotos',
    versao: m.versao,
    fotos: m.fotos.map((f, i) => ({
      hash: f.hash,
      tipo: f.foto.type,
      tamanho: bytes[i]!.byteLength,
    })),
  };
  const json = new TextEncoder().encode(JSON.stringify(cab));
  const saida = new Uint8Array(8 + json.byteLength + bytes.reduce((s, b) => s + b.byteLength, 0));
  saida.set(new TextEncoder().encode(MAGICA_FOTOS), 0);
  new DataView(saida.buffer).setUint32(4, json.byteLength);
  saida.set(json, 8);
  let pos = 8 + json.byteLength;
  for (const b of bytes) {
    saida.set(b, pos);
    pos += b.byteLength;
  }
  return saida.buffer;
}

function decodificarFotos(dados: ArrayBuffer): Extract<MensagemDoMestre, { tipo: 'fotos' }> {
  const b = new Uint8Array(dados);
  const n = new DataView(dados).getUint32(4);
  if (8 + n > b.byteLength) throw new MensagemInvalida('Cabeçalho cortado.');
  let cab: { versao: number; fotos: { hash: string; tipo: string; tamanho: number }[] };
  try {
    cab = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))) as typeof cab;
  } catch {
    throw new MensagemInvalida('Cabeçalho inválido.');
  }
  if (!Array.isArray(cab.fotos)) throw new MensagemInvalida('Fotos inválidas.');
  let pos = 8 + n;
  const fotos = cab.fotos.map((f) => {
    if (
      !HASH_VALIDO.test(f.hash) ||
      !TIPOS_DE_FOTO.has(f.tipo) ||
      !Number.isInteger(f.tamanho) ||
      f.tamanho < 0 ||
      pos + f.tamanho > b.byteLength
    )
      throw new MensagemInvalida('Foto inválida.');
    const foto = new Blob([b.slice(pos, pos + f.tamanho)], { type: f.tipo });
    pos += f.tamanho;
    return { hash: f.hash, foto };
  });
  return { tipo: 'fotos', versao: cab.versao, fotos };
}

/** Lê uma mensagem binária da sala: imagens ou fotos. */
export async function decodificarBinario(
  dados: ArrayBuffer,
  pisoAnterior: Blob | null,
): Promise<MensagemDoMestre> {
  const b = new Uint8Array(dados);
  if (b.byteLength >= 8 && new TextDecoder().decode(b.subarray(0, 4)) === MAGICA_FOTOS)
    return decodificarFotos(dados);
  return decodificarImagens(dados, pisoAnterior);
}
