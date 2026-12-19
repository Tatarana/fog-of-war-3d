/**
 * Leitura de imagens no navegador do mestre (etapa 2). A imagem não sai do computador: aqui ela é lida por
 * faixas e passa para as funções puras de `src/motor/leitura`.
 */
import {
  CONFIANCA_MINIMA,
  acumularFaixa,
  detectarGridPelosPerfis,
  escalarAlinhamento,
  novosPerfis,
  type GridDetectado,
  type Perfis,
} from '../motor';

/** Linhas lidas de cada vez: limita a memória em imagens grandes. */
const LINHAS_POR_FAIXA = 256;

/** Perfis de variação de brilho da imagem, lidos por faixas. */
export function perfisDoCanvas(canvas: HTMLCanvasElement): Perfis | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { width: largura, height: altura } = canvas;
  const perfis = novosPerfis(largura, altura);
  let anterior: Float32Array | null = null;
  for (let y0 = 0; y0 < altura; y0 += LINHAS_POR_FAIXA) {
    const linhas = Math.min(LINHAS_POR_FAIXA, altura - y0);
    const dados = ctx.getImageData(0, y0, largura, linhas).data;
    anterior = acumularFaixa(perfis, dados, largura, y0, linhas, anterior);
  }
  return perfis;
}

/** Acha o grid da imagem do mapa, já em px da imagem original. */
export function detectarGridNoCanvas(
  canvas: HTMLCanvasElement,
  larguraOriginal: number,
): (GridDetectado & { confiavel: boolean }) | null {
  const perfis = perfisDoCanvas(canvas);
  if (!perfis) return null;
  const achado = detectarGridPelosPerfis(perfis);
  if (!achado) return null;
  return {
    alinhamento: escalarAlinhamento(achado.alinhamento, larguraOriginal / canvas.width),
    confianca: achado.confianca,
    confiavel: achado.confianca >= CONFIANCA_MINIMA,
  };
}
