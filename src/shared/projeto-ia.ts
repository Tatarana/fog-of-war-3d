/**
 * Projeto de IA (etapa 6): formato dos arquivos que o Modo DM prepara ao criar o projeto e que as ferramentas
 * do agente servem. Compartilhado entre o front e o Worker.
 *
 * A imagem do mapa é recortada em trechos de 10 × 10 quadrados (mais 1 quadrado de contexto em volta), todos na
 * mesma escala, com o grid e os números das linhas escritos nas margens. O agente lê as coordenadas em vez de
 * contar quadrados. Cada trecho vai em JPEG (para ver) e em RGBA cru comprimido (para a conferência desenhar a
 * planta por cima no Worker, sem decodificar JPEG).
 */

/** Lado de um quadrado nos trechos, em pixels. */
export const PX_POR_QUADRADO_TRECHO = 40;
/** Quadrados de cada trecho, sem contar o contexto. */
export const QUADRADOS_POR_TRECHO = 10;
/** Quadrados de contexto em volta do trecho. */
export const CONTEXTO_DO_TRECHO = 1;
/** Margem com os números das linhas, em pixels. */
export const MARGEM_DO_TRECHO = 28;
/** Maior lado da visão geral, em pixels. */
export const LADO_DA_VISAO_GERAL = 1400;

export interface TrechoDoProjeto {
  i: number;
  j: number;
  /** Janela mostrada, em linhas do grid (inclui o contexto). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  larguraPx: number;
  alturaPx: number;
}

export interface ManifestoDoProjeto {
  versao: 1;
  largura: number;
  altura: number;
  pxPorQuadrado: number;
  margemPx: number;
  trechos: TrechoDoProjeto[];
  visaoGeral: { larguraPx: number; alturaPx: number; pxPorQuadrado: number; margemPx: number };
}

/** Nomes de arquivo aceitos num projeto. */
export const ARQUIVO_DO_PROJETO =
  /^(manifesto\.json|visao-geral\.jpg|regua\.jpg|trecho-\d{1,3}-\d{1,3}\.(jpg|rgbaz))$/;

/** Maior arquivo de um projeto. */
export const TAMANHO_MAX_ARQUIVO_DO_PROJETO = 6 * 1024 * 1024;

export const nomeDoTrecho = (i: number, j: number, tipo: 'jpg' | 'rgbaz'): string =>
  `trecho-${i}-${j}.${tipo}`;

/** Janelas dos trechos de um mapa de `largura` × `altura` quadrados. */
export function trechosDoMapa(largura: number, altura: number): TrechoDoProjeto[] {
  const r: TrechoDoProjeto[] = [];
  const s = PX_POR_QUADRADO_TRECHO;
  for (let j = 0; j * QUADRADOS_POR_TRECHO < altura; j++)
    for (let i = 0; i * QUADRADOS_POR_TRECHO < largura; i++) {
      const x0 = Math.max(0, i * QUADRADOS_POR_TRECHO - CONTEXTO_DO_TRECHO);
      const y0 = Math.max(0, j * QUADRADOS_POR_TRECHO - CONTEXTO_DO_TRECHO);
      const x1 = Math.min(largura, (i + 1) * QUADRADOS_POR_TRECHO + CONTEXTO_DO_TRECHO);
      const y1 = Math.min(altura, (j + 1) * QUADRADOS_POR_TRECHO + CONTEXTO_DO_TRECHO);
      r.push({
        i,
        j,
        x0,
        y0,
        x1,
        y1,
        larguraPx: (x1 - x0) * s + 2 * MARGEM_DO_TRECHO,
        alturaPx: (y1 - y0) * s + 2 * MARGEM_DO_TRECHO,
      });
    }
  return r;
}

/** Trecho cujo miolo contém o quadrado (x, y). */
export function trechoDoQuadrado(
  m: ManifestoDoProjeto,
  x: number,
  y: number,
): TrechoDoProjeto | null {
  const i = Math.floor(x / QUADRADOS_POR_TRECHO);
  const j = Math.floor(y / QUADRADOS_POR_TRECHO);
  return m.trechos.find((t) => t.i === i && t.j === j) ?? null;
}

/** Código curto do projeto: 6 letras e números, sem os que se confundem (0/O, 1/I/L). */
export const ALFABETO_DO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODIGO_DO_PROJETO = /^[A-HJKMNP-Z2-9]{6}$/;

/** Prefixo dos tokens do agente. */
export const PREFIXO_TOKEN_AGENTE = 'fog3d_';

export interface TokenDoAgente {
  id: string;
  nome: string;
  criadoEm: number;
  ultimoUso: number | null;
}
