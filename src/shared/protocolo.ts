/**
 * Mensagens entre o Modo DM e a visão player (docs/arquitetura.md §4).
 *
 * A visão player recebe só o que os jogadores podem ver: nada aqui pode carregar segredo. O pacote é montado
 * pelo filtro (`motor/filtro.ts`), no PC do mestre, antes de sair. A TV usa um canal entre janelas; o
 * notebook (etapa 4) usará a mesma mensagem pela rede.
 *
 * Por enquanto o mestre manda a cena filtrada inteira a cada mudança: ela é pequena e o canal é local. Na
 * etapa 4, com rede, entram as diferenças.
 */
import type { Ponto, TipoPorta } from '../motor/tipos';

export const VERSAO_PROTOCOLO = 1;

/** Área descoberta, em quadrados. A visão player não recebe o tamanho do mapa, só esta caixa. */
export interface AreaDescoberta {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface TrechoDeParede {
  /** Identificador opaco: não revela de que parede veio nem quantos trechos ela tem. */
  id: string;
  a: Ponto;
  b: Ponto;
  altura: number;
}

/** Porta vista. Não diz se está trancada nem se é secreta. */
export interface PortaVista {
  id: string;
  a: Ponto;
  b: Ponto;
  tipo: TipoPorta;
  aberta: boolean;
}

/** Miniatura que os jogadores veem. Criaturas vão sem nome. */
export interface MiniaturaVista {
  id: string;
  lado: 'jogador' | 'criatura';
  nome: string | null;
  tamanho: number;
  x: number;
  y: number;
  tocha: boolean;
  cor: string;
  /** Hash da foto da miniatura real (etapa 5); a foto vai à parte, na mensagem `fotos`. */
  foto?: string;
}

/** Peça vista: só o que é preciso para desenhá-la. */
export interface PecaVista {
  id: string;
  modelo: string;
  x: number;
  y: number;
  giro: number;
  escala: number;
  largura?: number;
  profundidade?: number;
}

export interface LuzVista {
  id: string;
  x: number;
  y: number;
  altura: number;
  alcance: number;
  cor: string;
}

/** A cena filtrada. */
export interface CenaJogadores {
  paredes: TrechoDeParede[];
  portas: PortaVista[];
  miniaturas: MiniaturaVista[];
  /** Ausente nas versões antigas do Modo DM. */
  pecas?: PecaVista[];
  luzes: LuzVista[];
  escuridaoAtiva: boolean;
  corte: 'rebaixadas' | 'transparentes';
  /** Tema do mapa (aparência das paredes). Não é segredo. */
  tema?: string;
  /** Quantas luzes fazem sombra (ajuste de desempenho do mestre). Ausente nas versões antigas. */
  sombras?: number;
}

/** Máscaras recortadas na área descoberta, um byte por pixel (alfa: 255 = coberto/escuro). */
export interface MascarasJogadores {
  largura: number;
  altura: number;
  cobertura: Uint8Array;
  visao: Uint8Array;
  escuridao: Uint8Array;
}

/** Imagem do piso recortada na área descoberta; o que está coberto sai apagado. */
export interface ImagensJogadores {
  area: AreaDescoberta;
  piso: Blob | null;
  mascaras: MascarasJogadores;
}

export interface FotoDeMiniatura {
  hash: string;
  foto: Blob;
}

export interface CameraJogadores {
  alvoX: number;
  alvoZ: number;
  azimute: number;
  elevacao: number;
  zoom: number;
}

export type MensagemDoMestre =
  | { tipo: 'cena'; versao: number; seq: number; cena: CenaJogadores }
  | { tipo: 'imagens'; versao: number; seq: number; imagens: ImagensJogadores | null }
  | { tipo: 'camera'; versao: number; camera: CameraJogadores; animar: boolean }
  /** Fotos das miniaturas que acabaram de aparecer (cada uma vai uma vez por tela). */
  | { tipo: 'fotos'; versao: number; fotos: FotoDeMiniatura[] }
  /** O mestre fechou o mapa ou a janela: a TV volta a esperar. */
  | { tipo: 'fim'; versao: number };

export type MensagemDaTela = { tipo: 'ola'; versao: number } | { tipo: 'tchau'; versao: number };

/** Nome do canal entre as janelas do mesmo PC. */
export const CANAL_LOCAL = 'fog-of-war-3d/mesa';
