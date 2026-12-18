/**
 * Formatos da API de mapas na nuvem (parte 1e), compartilhados entre o Modo DM e o Worker. Portados do
 * `fog-of-war-cloud`, com o mapa no formato novo (`motor/tipos.ts`).
 */
import type { Mapa } from '../motor/tipos';

export type ArquivoDoMapa = 'imagem' | 'nevoa' | 'memoria';

export interface MapaResumo {
  id: string;
  nome: string;
  ordem: number;
  largura: number;
  altura: number;
  versao: number;
  atualizadoEm: number;
}

export interface MapaCompleto extends MapaResumo {
  mapa: Mapa;
  imagemKey: string | null;
  nevoaKey: string | null;
  memoriaKey: string | null;
}

/** PUT /api/campanhas/:id/mapas/:mapa */
export interface PedidoGravarMapa {
  ordem: number;
  mapa: Mapa;
  /** Chaves devolvidas por PUT …/arquivos/:tipo. A imagem pode faltar (mapa criado do zero). */
  imagemKey: string | null;
  nevoaKey: string | null;
  memoriaKey: string | null;
  /** Versão em que esta gravação se baseia (0 = mapa novo). */
  versaoBase: number;
}

export interface RespostaGravarMapa {
  versao: number;
  atualizadoEm: number;
}

/** Corpo do 409: outro aparelho gravou antes. */
export interface ConflitoMapa {
  erro: string;
  versaoAtual: number;
}
