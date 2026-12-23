/**
 * Leitura de imagens no navegador do mestre (etapa 2). A imagem não sai do computador: aqui ela é lida por
 * faixas e passa para as funções puras de `src/motor/leitura`.
 */
import {
  CELULAS_POR_QUADRADO,
  CONFIANCA_MINIMA,
  RAIO_DO_EXEMPLO,
  acumularFaixa,
  brilhoDeRGBA,
  celulasDeRGBA,
  limitesDaImagem,
  type Celulas,
  type ColunaAchada,
  type ExemploDeLeitura,
  type ImagemPiso,
  type Ponto,
  detectarGridPelosPerfis,
  escalarAlinhamento,
  refinarGridPerto,
  type Alinhamento,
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

/**
 * Refina o grid que o mestre marcou com dois cliques (`chute`, em px da imagem original). `canvas` pode ser uma
 * cópia reduzida da imagem.
 */
export function refinarGridNoCanvas(
  canvas: HTMLCanvasElement,
  larguraOriginal: number,
  chute: Alinhamento,
): GridDetectado | null {
  const perfis = perfisDoCanvas(canvas);
  if (!perfis) return null;
  const f = larguraOriginal / canvas.width;
  const r = refinarGridPerto(perfis, escalarAlinhamento(chute, 1 / f));
  return r && { alinhamento: escalarAlinhamento(r.alinhamento, f), confianca: r.confianca };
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

/** Pixels de cada célula na cópia da imagem lida para a separação de piso e parede. */
const PX_POR_CELULA = 4;

/** Lê as células da imagem do mapa, na grade alinhada ao grid. */
export function celulasDoMapa(canvas: HTMLCanvasElement, piso: ImagemPiso): Celulas | null {
  const lim = limitesDaImagem(piso);
  const x0 = Math.floor(lim.x0);
  const y0 = Math.floor(lim.y0);
  const colunas = (Math.ceil(lim.x1) - x0) * CELULAS_POR_QUADRADO;
  const linhas = (Math.ceil(lim.y1) - y0) * CELULAS_POR_QUADRADO;
  if (colunas <= 0 || linhas <= 0) return null;
  const copia = document.createElement('canvas');
  copia.width = colunas * PX_POR_CELULA;
  copia.height = linhas * PX_POR_CELULA;
  const ctx = copia.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  // O canvas exibido pode ser menor que a imagem original (limite da placa de vídeo).
  const escala = canvas.width / piso.larguraPx;
  const al = piso.alinhamento;
  const lado = al.pxPorQuadrado * escala;
  ctx.imageSmoothingQuality = 'high';
  // Pixel p do canvas cai no quadrado (p − origem) / lado; na cópia, em (quadrado − x0) × células × px.
  // Partes da grade fora da imagem ficam transparentes e não são lidas.
  const k = (PX_POR_CELULA * CELULAS_POR_QUADRADO) / lado;
  ctx.drawImage(
    canvas,
    (-al.origemX * escala - x0 * lado) * k,
    (-al.origemY * escala - y0 * lado) * k,
    canvas.width * k,
    canvas.height * k,
  );
  const dados = ctx.getImageData(0, 0, copia.width, copia.height).data;
  const c = celulasDeRGBA(dados, colunas, linhas, PX_POR_CELULA, x0, y0);
  c.brilho = brilhoDeRGBA(
    dados,
    copia.width,
    copia.height,
    PX_POR_CELULA * CELULAS_POR_QUADRADO,
    x0,
    y0,
  );
  return c;
}

/** Cores da camada de leitura. */
const COR_PISO = 'rgba(90, 220, 120, 0.38)';
const COR_RESTO = 'rgba(230, 70, 60, 0.28)';

/** Cor das colunas sugeridas. */
const COR_COLUNA = '#e066ff';

export type EstadoDaSugestao = 'normal' | 'duvidosa' | 'descartada';

export interface SugestoesDesenhadas {
  paredes: { seg: readonly [Ponto, Ponto]; estado: EstadoDaSugestao }[];
  portas: { seg: readonly [Ponto, Ponto]; estado: EstadoDaSugestao }[];
  colunas: { coluna: ColunaAchada; estado: EstadoDaSugestao }[];
}

const COR_SUGESTAO: Record<EstadoDaSugestao, string> = {
  normal: '#ffd84d',
  duvidosa: '#ff9a3c',
  descartada: '#8a8a8a',
};

/**
 * Imagem da camada de leitura: piso em verde, o resto em vermelho, paredes sugeridas em amarelo (duvidosas
 * em laranja, descartadas em cinza tracejado), portas sugeridas em azul, colunas sugeridas em lilás e os
 * exemplos clicados como círculos.
 */
export function desenharLeitura(
  c: Celulas,
  mascara: Uint8Array | null,
  exemplos: readonly ExemploDeLeitura[],
  sugestoes: SugestoesDesenhadas | null = null,
): HTMLCanvasElement {
  const px = 4;
  const canvas = document.createElement('canvas');
  canvas.width = c.colunas * px;
  canvas.height = c.linhas * px;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  if (mascara)
    for (let y = 0; y < c.linhas; y++)
      for (let x = 0; x < c.colunas; x++) {
        const i = y * c.colunas + x;
        if (!c.dentro[i]) continue;
        ctx.fillStyle = mascara[i] ? COR_PISO : COR_RESTO;
        ctx.fillRect(x * px, y * px, px, px);
      }
  const escala = CELULAS_POR_QUADRADO * px;
  const linha = (
    seg: readonly [Ponto, Ponto],
    largura: number,
    cor: string,
    traco: number[],
  ): void => {
    const [a, b] = seg;
    ctx.setLineDash(traco);
    ctx.lineWidth = largura;
    ctx.strokeStyle = cor;
    ctx.beginPath();
    ctx.moveTo((a[0] - c.x0) * escala, (a[1] - c.y0) * escala);
    ctx.lineTo((b[0] - c.x0) * escala, (b[1] - c.y0) * escala);
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  if (sugestoes) {
    // Descartadas por baixo, finas e tracejadas; as outras por cima, com contorno escuro.
    for (const { seg, estado } of sugestoes.paredes)
      if (estado === 'descartada') linha(seg, 2, COR_SUGESTAO.descartada, [6, 6]);
    for (const { seg, estado } of sugestoes.paredes)
      if (estado !== 'descartada') {
        linha(seg, 6, '#000', []);
        linha(seg, 3, COR_SUGESTAO[estado], []);
      }
    for (const { seg, estado } of sugestoes.portas) {
      if (estado === 'descartada') linha(seg, 3, COR_SUGESTAO.descartada, [4, 4]);
      else {
        linha(seg, 9, '#000', []);
        linha(seg, 6, '#4dc3ff', []);
      }
    }
    for (const { coluna, estado } of sugestoes.colunas) {
      ctx.beginPath();
      ctx.arc(
        (coluna.x - c.x0) * escala,
        (coluna.y - c.y0) * escala,
        (coluna.diametro / 2) * escala,
        0,
        2 * Math.PI,
      );
      ctx.setLineDash(estado === 'descartada' ? [4, 4] : []);
      ctx.lineWidth = estado === 'descartada' ? 2 : 5;
      ctx.strokeStyle = estado === 'descartada' ? COR_SUGESTAO.descartada : '#000';
      ctx.stroke();
      if (estado !== 'descartada') {
        ctx.lineWidth = 3;
        ctx.strokeStyle = COR_COLUNA;
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }
  for (const e of exemplos) {
    ctx.beginPath();
    ctx.arc((e.x - c.x0) * escala, (e.y - c.y0) * escala, RAIO_DO_EXEMPLO * escala, 0, 2 * Math.PI);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = e.classe === 'piso' ? '#5cff86' : '#ff6a5c';
    ctx.stroke();
  }
  return canvas;
}
