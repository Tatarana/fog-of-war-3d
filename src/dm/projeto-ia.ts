/**
 * Projeto de IA no Modo DM (etapa 6): prepara os arquivos que o agente lê (trechos da imagem com o grid e as
 * coordenadas escritas, visão geral e manifesto) e desenha a imagem original e os comentários por baixo do mapa,
 * só para o mestre.
 */
import type { Alinhamento, Mapa } from '../motor';
import {
  LADO_DA_VISAO_GERAL,
  MARGEM_DO_TRECHO,
  PX_POR_QUADRADO_TRECHO,
  nomeDoTrecho,
  trechosDoMapa,
  type ManifestoDoProjeto,
  type TrechoDoProjeto,
} from '../shared/projeto-ia';

type Fonte = ImageBitmap | HTMLCanvasElement;

function canvas2d(l: number, a: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = l;
  c.height = a;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('O navegador não conseguiu desenhar.');
  return { c, ctx };
}

const blobDe = (c: HTMLCanvasElement, tipo: string, q?: number): Promise<Blob> =>
  new Promise((ok, falha) =>
    c.toBlob((b) => (b ? ok(b) : falha(new Error('Não foi possível gerar a imagem.'))), tipo, q),
  );

async function deflarRaw(bytes: Uint8Array): Promise<Blob> {
  const stream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Response(stream).blob();
}

/**
 * Desenha uma janela do mapa (em linhas do grid) com a imagem original, o grid e os números das linhas nas
 * margens. `cada` diz de quantas em quantas linhas escrever o número.
 */
function desenharJanela(
  fonte: Fonte,
  al: Alinhamento,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  s: number,
  margem: number,
  cada: number,
  comLinhas = true,
): HTMLCanvasElement {
  const L = Math.round((x1 - x0) * s + 2 * margem);
  const A = Math.round((y1 - y0) * s + 2 * margem);
  const { c, ctx } = canvas2d(L, A);
  ctx.fillStyle = '#202020';
  ctx.fillRect(0, 0, L, A);
  ctx.fillStyle = '#000';
  ctx.fillRect(margem, margem, L - 2 * margem, A - 2 * margem);
  const p = al.pxPorQuadrado;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    fonte,
    al.origemX + x0 * p,
    al.origemY + y0 * p,
    (x1 - x0) * p,
    (y1 - y0) * p,
    margem,
    margem,
    (x1 - x0) * s,
    (y1 - y0) * s,
  );
  // Grid: todas as linhas finas; as numeradas um pouco mais fortes.
  for (let x = x0; x <= x1 && comLinhas; x++) {
    const px = Math.round(margem + (x - x0) * s) + 0.5;
    ctx.strokeStyle = x % cada === 0 ? 'rgba(0,255,255,0.75)' : 'rgba(0,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, margem);
    ctx.lineTo(px, A - margem);
    ctx.stroke();
  }
  for (let y = y0; y <= y1 && comLinhas; y++) {
    const py = Math.round(margem + (y - y0) * s) + 0.5;
    ctx.strokeStyle = y % cada === 0 ? 'rgba(0,255,255,0.75)' : 'rgba(0,255,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(margem, py);
    ctx.lineTo(L - margem, py);
    ctx.stroke();
  }
  ctx.font = `bold ${Math.min(13, Math.max(10, Math.round(margem * 0.45)))}px sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let x = x0; x <= x1; x++) {
    if (x % cada) continue;
    const px = margem + (x - x0) * s;
    ctx.fillText(String(x), px, margem / 2);
    ctx.fillText(String(x), px, A - margem / 2);
  }
  for (let y = y0; y <= y1; y++) {
    if (y % cada) continue;
    const py = margem + (y - y0) * s;
    ctx.fillText(String(y), margem / 2, py);
    ctx.fillText(String(y), L - margem / 2, py);
  }
  // Nos trechos, um tracinho nas margens marca cada meia linha (paredes de mapas reais caem nelas).
  if (cada === 1) {
    const t = Math.max(3, Math.round(margem * 0.22));
    ctx.fillStyle = 'rgba(0,255,255,0.9)';
    for (let x = x0; x < x1; x++) {
      const px = Math.round(margem + (x + 0.5 - x0) * s);
      ctx.fillRect(px, margem - t, 1, t);
      ctx.fillRect(px, A - margem, 1, t);
    }
    for (let y = y0; y < y1; y++) {
      const py = Math.round(margem + (y + 0.5 - y0) * s);
      ctx.fillRect(margem - t, py, t, 1);
      ctx.fillRect(L - margem, py, t, 1);
    }
  }
  return c;
}

export interface ArquivosDoProjeto {
  arquivos: Map<string, Blob>;
  manifesto: ManifestoDoProjeto;
}

/** Gera os arquivos do projeto a partir da imagem original (resolução cheia) e do grid confirmado. */
export async function gerarArquivosDoProjeto(
  fonte: Fonte,
  al: Alinhamento,
  largura: number,
  altura: number,
  progresso?: (feitos: number, total: number) => void,
): Promise<ArquivosDoProjeto> {
  const arquivos = new Map<string, Blob>();
  const trechos = trechosDoMapa(largura, altura);
  const s = PX_POR_QUADRADO_TRECHO;
  for (const [n, t] of trechos.entries()) {
    progresso?.(n, trechos.length);
    const c = desenharJanela(fonte, al, t.x0, t.y0, t.x1, t.y1, s, MARGEM_DO_TRECHO, 1);
    if (c.width !== t.larguraPx || c.height !== t.alturaPx)
      throw new Error('Tamanho inesperado de trecho.');
    arquivos.set(nomeDoTrecho(t.i, t.j, 'jpg'), await blobDe(c, 'image/jpeg', 0.9));
    // Para o servidor (lupa e conferir), a mesma janela sem as linhas do grid por cima do desenho.
    const limpa = desenharJanela(fonte, al, t.x0, t.y0, t.x1, t.y1, s, MARGEM_DO_TRECHO, 1, false);
    const dados = limpa.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    arquivos.set(nomeDoTrecho(t.i, t.j, 'rgbaz'), await deflarRaw(new Uint8Array(dados.buffer)));
  }
  const g = Math.min(40, LADO_DA_VISAO_GERAL / Math.max(largura, altura));
  const margemGeral = 24;
  const geral = desenharJanela(fonte, al, 0, 0, largura, altura, g, margemGeral, 5);
  arquivos.set('visao-geral.jpg', await blobDe(geral, 'image/jpeg', 0.88));
  const manifesto: ManifestoDoProjeto = {
    versao: 1,
    largura,
    altura,
    pxPorQuadrado: s,
    margemPx: MARGEM_DO_TRECHO,
    trechos: trechos satisfies TrechoDoProjeto[],
    visaoGeral: {
      larguraPx: geral.width,
      alturaPx: geral.height,
      pxPorQuadrado: g,
      margemPx: margemGeral,
    },
  };
  arquivos.set(
    'manifesto.json',
    new Blob([JSON.stringify(manifesto)], { type: 'application/json' }),
  );
  progresso?.(trechos.length, trechos.length);
  return { arquivos, manifesto };
}

/** Prévia do grid sobre a imagem, para o mestre confirmar antes de criar o projeto. */
export function desenharPreviaDoGrid(
  destino: HTMLCanvasElement,
  fonte: Fonte,
  al: Alinhamento,
  larguraPx: number,
  alturaPx: number,
  zoom = 1,
  marca?: { x: number; y: number } | null,
): number {
  const escala = Math.min(1, 900 / Math.max(larguraPx, alturaPx)) * zoom;
  destino.width = Math.round(larguraPx * escala);
  destino.height = Math.round(alturaPx * escala);
  const ctx = destino.getContext('2d');
  if (!ctx) return escala;
  ctx.imageSmoothingEnabled = zoom <= 1;
  ctx.drawImage(fonte, 0, 0, destino.width, destino.height);
  ctx.strokeStyle = 'rgba(0,255,255,0.8)';
  ctx.lineWidth = 1;
  const p = al.pxPorQuadrado * escala;
  const marcar = (): void => {
    if (!marca) return;
    ctx.fillStyle = '#ffcc00';
    ctx.beginPath();
    ctx.arc(marca.x * escala, marca.y * escala, 4, 0, 2 * Math.PI);
    ctx.fill();
  };
  if (p < 2) {
    marcar();
    return escala;
  }
  const ox = al.origemX * escala;
  const oy = al.origemY * escala;
  ctx.beginPath();
  for (let x = ox; x <= destino.width; x += p) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, destino.height);
  }
  for (let y = oy; y <= destino.height; y += p) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(destino.width, Math.round(y) + 0.5);
  }
  ctx.stroke();
  marcar();
  return escala;
}

/**
 * Piso que o mestre vê num projeto de IA: o piso do tema, a imagem original por cima (se pedida) e os
 * comentários marcados. A TV continua recebendo só o piso do tema.
 */
export function pisoDoMestre(
  base: HTMLCanvasElement,
  m: Mapa,
  referencia: Fonte | null,
  opacidade: number,
): HTMLCanvasElement {
  const comentarios = m.comentarios ?? [];
  if (!m.projeto || (!referencia && !comentarios.length)) return base;
  const { c, ctx } = canvas2d(base.width, base.height);
  ctx.drawImage(base, 0, 0);
  const L = base.width / m.largura;
  if (referencia) {
    const al = m.projeto.referencia.alinhamento;
    ctx.globalAlpha = opacidade;
    ctx.drawImage(
      referencia,
      al.origemX,
      al.origemY,
      m.largura * al.pxPorQuadrado,
      m.altura * al.pxPorQuadrado,
      0,
      0,
      base.width,
      base.height,
    );
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  comentarios.forEach((k, n) => {
    const x = k.x * L;
    const y = k.y * L;
    const r = Math.max(8, L * 0.32);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = k.resolvido ? 'rgba(60,190,90,0.9)' : 'rgba(255,210,0,0.95)';
    ctx.fill();
    ctx.lineWidth = Math.max(2, r * 0.15);
    ctx.strokeStyle = '#000';
    ctx.stroke();
    ctx.fillStyle = '#000';
    ctx.font = `bold ${Math.round(r)}px sans-serif`;
    ctx.fillText(`C${n + 1}`, x, y);
  });
  return c;
}
