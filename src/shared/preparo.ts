/**
 * Preparo de um projeto de IA criado pelo agente (MCP): o que o Worker e a página `preparar.html` trocam.
 * A página roda no navegador remoto da Cloudflare, ou em qualquer navegador se ele não estiver disponível.
 */
import type { Alinhamento } from '../motor/tipos';

/** Grid pedido pelo agente, em pixels da imagem original. */
export type PedidoDeGrid =
  /** Dois cantos opostos de uma área com `quadrados` quadrados no lado maior; a página refina pela imagem. */
  | { tipo: 'marca'; de: [number, number]; ate: [number, number]; quadrados: number }
  /** Valores exatos, sem refino. */
  | { tipo: 'exato'; alinhamento: Alinhamento };

export interface TarefaDePreparo {
  nome: string;
  pedido: PedidoDeGrid | null;
}

export type OrigemDoGrid = 'achado' | 'marca' | 'marca_sem_refino' | 'exato';

export type ResultadoDoPreparo =
  | {
      tipo: 'pronto';
      larguraPx: number;
      alturaPx: number;
      alinhamento: Alinhamento;
      origem: OrigemDoGrid;
      confianca: number | null;
    }
  /** Não achou o grid: a página enviou só a prévia com a régua em pixels. */
  | { tipo: 'sem_grid'; larguraPx: number; alturaPx: number }
  | { tipo: 'erro'; mensagem: string };

/** Prévia da imagem com régua em pixels, para o agente marcar o grid quando a leitura não o acha. */
export const ARQUIVO_DA_REGUA = 'regua.jpg';

/** Confiança mínima para aceitar o refino do quadrado marcado; abaixo disso vale a marca como veio. */
export const CONFIANCA_DO_REFINO = 0.08;

/** Maior mapa aceito, em quadrados de lado: acima disso o grid quase certamente está errado. */
export const LADO_MAXIMO_DO_PROJETO = 200;
