/**
 * Camadas raster da névoa. Portadas do `fog-of-war-cloud` (`motor/camadas.ts`).
 *
 * Mudança em relação ao cloud: as funções desenham em QUADRADOS do mapa. Quem cria a camada aplica no
 * contexto a transformação de quadrados para pixels (`transformarCamada`), e a mesma conta vale para
 * qualquer resolução.
 *
 * Camadas (alfa 255 = coberto, 0 = aberto):
 * - névoa: o que o mestre revelou ou cobriu à mão;
 * - memória: tudo o que as miniaturas de jogador já viram;
 * - visão: o que elas veem agora (nova: separa a área lembrada da vista agora, para a área lembrada
 *   aparecer esmaecida e sem criaturas);
 * - cobertura: o que os jogadores não veem (névoa − visão − memória, se ligada);
 * - escuridão: o que as luzes não iluminam.
 */
import { poligonoDeVisao } from './geometria';
import {
  alcanceDaLinhaDeVisao,
  fontesDeLuz,
  jogadores,
  pontosDoTrajeto,
  type OpcoesVisao,
} from './cena';
import type { Mapa, Ponto, XY } from './tipos';
import { bloqueadoresDoMapa } from './visao';

/** Pixels por quadrado nas camadas, e o maior lado aceito, em pixels. */
export const PX_POR_QUADRADO_CAMADA = 24;
export const LADO_MAX_CAMADA = 2048;

/** Opacidade da memória sob a escuridão: o já visto fica só escurecido. */
export const ESCURIDAO_LEMBRADA = 'rgba(0,0,0,.62)';

/**
 * Largura do traço em volta da área vista, em quadrados. As paredes ficam exatamente na borda do polígono
 * de visão; o traço garante que a face de cada parede vista caia dentro da área aberta.
 */
export const MARGEM_DA_VISAO = 0.24;

export type Contexto2D = Pick<
  CanvasRenderingContext2D,
  | 'globalCompositeOperation'
  | 'globalAlpha'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineJoin'
  | 'beginPath'
  | 'closePath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'fill'
  | 'stroke'
  | 'fillRect'
  | 'clearRect'
  | 'drawImage'
  | 'save'
  | 'restore'
  | 'clip'
  | 'createRadialGradient'
  | 'setTransform'
>;

export interface Camada {
  ctx: Contexto2D;
  imagem: CanvasImageSource;
  /** Tamanho em pixels. */
  largura: number;
  altura: number;
}

/** Área do mapa coberta pelas camadas, em quadrados, e a resolução. */
export interface Enquadramento {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Pixels por quadrado. */
  K: number;
  largura: number;
  altura: number;
}

/** Resolução das camadas para uma área do mapa: 24 px por quadrado, até 2048 px no lado maior. */
export function enquadrarCamadas(x0: number, y0: number, x1: number, y1: number): Enquadramento {
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const K = Math.min(PX_POR_QUADRADO_CAMADA, LADO_MAX_CAMADA / Math.max(w, h));
  return {
    x0,
    y0,
    x1,
    y1,
    K,
    largura: Math.max(1, Math.round(w * K)),
    altura: Math.max(1, Math.round(h * K)),
  };
}

/** Faz o contexto desenhar em quadrados do mapa. */
export function transformarCamada(ctx: Contexto2D, e: Enquadramento): void {
  ctx.setTransform(e.K, 0, 0, e.K, -e.x0 * e.K, -e.y0 * e.K);
}

/** Apaga a camada inteira, ignorando a transformação. */
function limpar(c: Camada): void {
  c.ctx.save();
  c.ctx.setTransform(1, 0, 0, 1, 0, 0);
  c.ctx.clearRect(0, 0, c.largura, c.altura);
  c.ctx.restore();
}

/** Pinta a camada inteira, ignorando a transformação. */
function pintar(c: Camada, cor: string): void {
  c.ctx.save();
  c.ctx.setTransform(1, 0, 0, 1, 0, 0);
  c.ctx.fillStyle = cor;
  c.ctx.fillRect(0, 0, c.largura, c.altura);
  c.ctx.restore();
}

/** Copia uma camada inteira em outra do mesmo tamanho, ignorando a transformação. */
function copiar(destino: Camada, origem: Camada): void {
  destino.ctx.save();
  destino.ctx.setTransform(1, 0, 0, 1, 0, 0);
  destino.ctx.drawImage(origem.imagem, 0, 0);
  destino.ctx.restore();
}

/** Névoa nova: tudo coberto. A memória começa vazia. */
export function iniciarCamadas(nevoa: Camada, memoria: Camada): void {
  nevoa.ctx.globalCompositeOperation = 'source-over';
  pintar(nevoa, '#000');
  limpar(memoria);
}

/** Pincel: círculo de raio `r` (quadrados) com borda suave. */
export function carimbar(nevoa: Camada, x: number, y: number, r: number, revelar: boolean): void {
  const rr = Math.max(0.05, r);
  const g = nevoa.ctx.createRadialGradient(x, y, rr * 0.55, x, y, rr);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  nevoa.ctx.globalCompositeOperation = revelar ? 'destination-out' : 'source-over';
  nevoa.ctx.fillStyle = g;
  nevoa.ctx.beginPath();
  nevoa.ctx.arc(x, y, rr, 0, 2 * Math.PI);
  nevoa.ctx.fill();
  nevoa.ctx.globalCompositeOperation = 'source-over';
}

/** Revelar tudo, ou cobrir tudo (cobrir também apaga a memória). */
export function preencherTudo(nevoa: Camada, memoria: Camada, revelar: boolean): void {
  nevoa.ctx.globalCompositeOperation = 'source-over';
  if (revelar) {
    limpar(nevoa);
    return;
  }
  pintar(nevoa, '#000');
  limpar(memoria);
}

/** Preenche o polígono, com um traço em volta para incluir a face das paredes na borda. */
export function preencherPoligono(ctx: Contexto2D, poly: readonly Ponto[], margem = 0): void {
  ctx.fillStyle = '#000';
  ctx.beginPath();
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
  if (margem > 0) {
    ctx.strokeStyle = '#000';
    ctx.lineWidth = margem;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

/**
 * Recompõe a visão atual e a cobertura dos jogadores: névoa do mestre, menos a memória (se "lembrar" estiver
 * ligado), menos o que cada miniatura de jogador vê agora. O que elas veem também entra na memória.
 * Devolve `true` se a memória foi alterada (precisa ser salva).
 */
export function comporCobertura(
  cobertura: Camada,
  visao: Camada,
  nevoa: Camada,
  memoria: Camada,
  mapa: Mapa,
  op: OpcoesVisao,
): boolean {
  const c = cobertura.ctx;
  c.globalCompositeOperation = 'source-over';
  limpar(cobertura);
  copiar(cobertura, nevoa);
  limpar(visao);
  c.globalCompositeOperation = 'destination-out';
  if (op.lembrarVisto) copiar(cobertura, memoria);

  let memoriaMudou = false;
  if (op.revelarAoMover) {
    const segs = bloqueadoresDoMapa(mapa);
    const R = alcanceDaLinhaDeVisao(mapa, op);
    for (const t of jogadores(mapa)) {
      memoriaMudou = true;
      const poly = poligonoDeVisao(t.x, t.y, R, segs);
      preencherPoligono(c, poly, MARGEM_DA_VISAO);
      preencherPoligono(memoria.ctx, poly, MARGEM_DA_VISAO);
      preencherPoligono(visao.ctx, poly, MARGEM_DA_VISAO);
    }
  }
  c.globalCompositeOperation = 'source-over';
  return memoriaMudou;
}

/**
 * Recompõe a escuridão: tudo escuro (ou só escurecido, se "lembrar" estiver ligado), menos a área
 * iluminada por cada luz até onde as paredes deixam.
 */
export function comporEscuridao(escuridao: Camada, mapa: Mapa, op: OpcoesVisao): void {
  const d = escuridao.ctx;
  d.globalCompositeOperation = 'source-over';
  limpar(escuridao);
  pintar(escuridao, op.lembrarVisto ? ESCURIDAO_LEMBRADA : '#000');

  const segs = bloqueadoresDoMapa(mapa);
  d.globalCompositeOperation = 'destination-out';
  for (const f of fontesDeLuz(mapa)) {
    const poly = poligonoDeVisao(f.x, f.y, f.R, segs);
    d.save();
    d.beginPath();
    poly.forEach(([px, py], i) => (i ? d.lineTo(px, py) : d.moveTo(px, py)));
    d.closePath();
    d.clip();
    const g = d.createRadialGradient(f.x, f.y, f.R * 0.3, f.x, f.y, f.R); // brilha no centro e esmaece
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    d.fillStyle = g;
    d.beginPath();
    d.arc(f.x, f.y, f.R, 0, 2 * Math.PI);
    d.fill();
    d.restore();
  }
  d.globalCompositeOperation = 'source-over';
}

/**
 * Guarda na memória o que a miniatura viu ao longo do trajeto de `de` até `para`.
 * Devolve `true` se a memória foi alterada.
 */
export function marcarTrajetoNaMemoria(
  memoria: Camada,
  mapa: Mapa,
  op: OpcoesVisao,
  de: XY,
  para: XY,
): boolean {
  if (!op.revelarAoMover) return false;
  const pontos = pontosDoTrajeto(mapa, op, de, para);
  if (!pontos.length) return false;
  const R = alcanceDaLinhaDeVisao(mapa, op);
  const segs = bloqueadoresDoMapa(mapa);
  for (const p of pontos)
    preencherPoligono(memoria.ctx, poligonoDeVisao(p.x, p.y, R, segs), MARGEM_DA_VISAO);
  return true;
}
