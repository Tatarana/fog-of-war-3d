/**
 * Arquivo `.nevoa` do fog-of-war (v1 e cloud): o pacote de "Exportar mapa" e também o que o botão
 * "Abrir em 3D" do cloud envia. Leitura portada de `fog-of-war-cloud/src/motor/arquivo-nevoa.ts`; a escrita
 * existe para os testes.
 *
 * Formato: "NDG1" + tamanho do cabeçalho (uint32 big-endian) + cabeçalho JSON + para cada mapa, em ordem,
 * a imagem, a névoa (PNG, se houver) e a memória (PNG, se houver).
 *
 * Coordenadas em pixels da imagem do mapa, como no cloud.
 */

export type PontoFow = readonly [x: number, y: number];

export interface ParedeFow {
  a: PontoFow;
  b: PontoFow;
  door?: boolean;
  open?: boolean;
}

export type ObjetoFow =
  | { id: string; k: 'c'; x: number; y: number; r: number }
  | { id: string; k: 'r'; x1: number; y1: number; x2: number; y2: number };

export interface LuzFow {
  id?: string;
  x: number;
  y: number;
  /** Alcance em pés. */
  ft: number;
  on: boolean;
}

export interface NotaFow {
  id: string;
  x: number;
  y: number;
  kind: 'room' | 'trap' | 'loot' | 'secret';
  n?: string;
  title?: string;
  text?: string;
  notes?: string;
  shown?: boolean;
}

export interface CriaturaFow {
  id: string;
  name: string;
  kind: 'monster' | 'npc';
  x: number;
  y: number;
  data?: string;
  show?: boolean;
  /** Tamanho em quadrados. */
  scale?: number;
  torch?: boolean;
  cold?: boolean;
}

export interface JogadorFow {
  x: number;
  y: number;
  torch?: boolean;
  /** Infravisão em pés. */
  infra?: number;
}

export interface GridFow {
  /** Lado de 1 quadrado em pixels; 0 = sem calibração. */
  px: number;
  ox: number;
  oy: number;
  objs?: ObjetoFow[];
  lights?: LuzFow[];
  pins?: NotaFow[];
}

export interface EstadoFow {
  walls: ParedeFow[];
  tokPos: (JogadorFow | null)[] | null;
  crit: CriaturaFow[];
  grid: GridFow | null;
}

export interface MapaFow {
  id: string;
  nome: string;
  estado: EstadoFow;
  imagem: Blob;
  nevoa: Blob | null;
  memoria: Blob | null;
}

export interface ConteudoNevoa {
  /** Fotos dos jogadores, em data URL. */
  fotos: (string | null)[];
  mapas: MapaFow[];
}

export class ArquivoNevoaInvalido extends Error {
  constructor(motivo: string) {
    super(`Arquivo .nevoa inválido (${motivo}).`);
  }
}

const ASSINATURA = 'NDG1';
/** Limite de cada pedaço: 200 MB. */
const TAMANHO_MAXIMO = 200 * 1024 * 1024;

const tamanhoValido = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= TAMANHO_MAXIMO;

interface MapaNoCabecalho {
  id?: unknown;
  name?: unknown;
  walls?: unknown;
  tokPos?: unknown;
  crit?: unknown;
  grid?: unknown;
  mapType?: unknown;
  mapLen?: unknown;
  fogLen?: unknown;
  seenLen?: unknown;
}

interface Cabecalho {
  v?: number;
  tokens?: unknown;
  maps?: unknown;
}

export async function lerArquivoNevoa(arquivo: Blob): Promise<ConteudoNevoa> {
  if (arquivo.size < 8) throw new ArquivoNevoaInvalido('curto demais');
  const inicio = new DataView(await arquivo.slice(0, 8).arrayBuffer());
  const assinatura = String.fromCharCode(
    inicio.getUint8(0),
    inicio.getUint8(1),
    inicio.getUint8(2),
    inicio.getUint8(3),
  );
  if (assinatura !== ASSINATURA) throw new ArquivoNevoaInvalido('assinatura');
  const tamCab = inicio.getUint32(4);
  if (8 + tamCab > arquivo.size) throw new ArquivoNevoaInvalido('cabeçalho maior que o arquivo');

  let cab: Cabecalho;
  try {
    cab = JSON.parse(await arquivo.slice(8, 8 + tamCab).text()) as Cabecalho;
  } catch {
    throw new ArquivoNevoaInvalido('cabeçalho não é JSON');
  }
  if (!cab || typeof cab !== 'object' || !Array.isArray(cab.maps ?? []))
    throw new ArquivoNevoaInvalido('cabeçalho');

  let pos = 8 + tamCab;
  const pedaco = (tam: number, tipo: string): Blob => {
    if (pos + tam > arquivo.size) throw new ArquivoNevoaInvalido('dados truncados');
    const b = arquivo.slice(pos, pos + tam, tipo);
    pos += tam;
    return b;
  };

  const mapas: MapaFow[] = [];
  for (const e of (cab.maps ?? []) as MapaNoCabecalho[]) {
    if (!e || typeof e !== 'object') throw new ArquivoNevoaInvalido('mapa');
    const fogLen = e.fogLen ?? 0;
    const seenLen = e.seenLen ?? 0;
    if (!tamanhoValido(e.mapLen) || !tamanhoValido(fogLen) || !tamanhoValido(seenLen))
      throw new ArquivoNevoaInvalido('tamanhos');
    const tipo = typeof e.mapType === 'string' ? e.mapType : '';
    const imagem = pedaco(e.mapLen, tipo);
    const nevoa = fogLen ? pedaco(fogLen, 'image/png') : null;
    const memoria = seenLen ? pedaco(seenLen, 'image/png') : null;
    mapas.push({
      id: typeof e.id === 'string' ? e.id : '',
      nome: typeof e.name === 'string' && e.name ? e.name : 'Mapa',
      estado: {
        walls: Array.isArray(e.walls) ? (e.walls as ParedeFow[]) : [],
        tokPos: Array.isArray(e.tokPos) ? (e.tokPos as (JogadorFow | null)[]) : null,
        crit: Array.isArray(e.crit) ? (e.crit as CriaturaFow[]) : [],
        grid: e.grid && typeof e.grid === 'object' ? (e.grid as GridFow) : null,
      },
      imagem,
      nevoa,
      memoria,
    });
  }
  const fotos = Array.isArray(cab.tokens)
    ? (cab.tokens as unknown[]).slice(0, 5).map((d) => (typeof d === 'string' ? d : null))
    : [];
  return { fotos, mapas };
}

/** Monta um `.nevoa` (para os testes). */
export function montarArquivoNevoa(c: ConteudoNevoa): Blob {
  const partes: Blob[] = [];
  const maps = c.mapas.map((m) => {
    partes.push(m.imagem);
    if (m.nevoa) partes.push(m.nevoa);
    if (m.memoria) partes.push(m.memoria);
    return {
      id: m.id,
      name: m.nome,
      ...m.estado,
      mapType: m.imagem.type,
      mapLen: m.imagem.size,
      fogLen: m.nevoa?.size ?? 0,
      seenLen: m.memoria?.size ?? 0,
    };
  });
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, tokens: c.fotos, maps }));
  const inicio = new DataView(new ArrayBuffer(8));
  for (let i = 0; i < 4; i++) inicio.setUint8(i, ASSINATURA.charCodeAt(i));
  inicio.setUint32(4, json.length);
  return new Blob([inicio.buffer, json, ...partes]);
}
