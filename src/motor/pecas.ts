/**
 * Peças (etapa 3c): móveis e objetos de um catálogo, que o mestre coloca, move, gira e escala. Funções puras.
 *
 * Cada modelo tem uma base (retângulo ou círculo) e uma altura, em quadrados, na escala 1. A base serve para
 * clicar na peça, para encaixá-la no grid e, se a peça bloquear a visão, para cortar a linha de visão e a
 * luz, como uma parede em volta dela.
 */
import { novoId } from './mapa';
import type { Mapa, Peca, Ponto, Segmento, XY } from './tipos';

export type FormaDaBase = 'retangulo' | 'circulo';

export interface ModeloDePeca {
  id: string;
  nome: string;
  forma: FormaDaBase;
  /** Medidas na escala 1, em quadrados (1 quadrado = 5 pés). No círculo, largura = diâmetro. */
  largura: number;
  profundidade: number;
  altura: number;
  /** Se a peça nova bloqueia a visão. O mestre pode mudar em cada peça. */
  bloqueiaVisao: boolean;
}

const modelo = (
  id: string,
  nome: string,
  forma: FormaDaBase,
  largura: number,
  profundidade: number,
  altura: number,
  bloqueiaVisao = false,
): ModeloDePeca => ({ id, nome, forma, largura, profundidade, altura, bloqueiaVisao });

/** Catálogo, na ordem em que aparece para o mestre. */
export const CATALOGO: readonly ModeloDePeca[] = [
  modelo('mesa', 'Mesa', 'retangulo', 2, 1, 0.6),
  modelo('mesa-redonda', 'Mesa redonda', 'circulo', 1.4, 1.4, 0.6),
  modelo('cadeira', 'Cadeira', 'retangulo', 0.5, 0.5, 0.8),
  modelo('banco', 'Banco', 'retangulo', 1.6, 0.4, 0.4),
  modelo('cama', 'Cama', 'retangulo', 1, 2, 0.5),
  modelo('bau', 'Baú', 'retangulo', 0.9, 0.6, 0.55),
  modelo('barril', 'Barril', 'circulo', 0.7, 0.7, 0.85),
  modelo('caixote', 'Caixote', 'retangulo', 0.8, 0.8, 0.7),
  modelo('estante', 'Estante', 'retangulo', 2, 0.5, 2, true),
  modelo('armario', 'Armário', 'retangulo', 1, 0.6, 1.9, true),
  modelo('altar', 'Altar', 'retangulo', 1.6, 0.9, 0.9),
  modelo('sarcofago', 'Sarcófago', 'retangulo', 0.9, 2, 0.8),
  modelo('estatua', 'Estátua', 'circulo', 0.9, 0.9, 2, true),
  modelo('coluna', 'Coluna', 'circulo', 0.8, 0.8, 2, true),
  modelo('bloco', 'Bloco de pedra', 'retangulo', 1, 1, 2, true),
  modelo('braseiro', 'Braseiro', 'circulo', 0.6, 0.6, 0.8),
  modelo('entulho', 'Entulho', 'circulo', 1.2, 1.2, 0.35),
];

/** Modelo escolhido quando o mestre ainda não escolheu nenhum. */
export const MODELO_PADRAO = CATALOGO[0]!;

/** Modelo da peça; um modelo desconhecido (de uma versão futura) vira uma caixa com o nome dele. */
export function modeloDaPeca(id: string): ModeloDePeca {
  return CATALOGO.find((m) => m.id === id) ?? { ...modelo(id, id, 'retangulo', 1, 1, 1) };
}

/** Escala aceita para uma peça. */
export const ESCALA_MINIMA = 0.25;
export const ESCALA_MAXIMA = 4;

/** Lados do polígono que representa um círculo. */
const LADOS_DO_CIRCULO = 12;

export interface MedidasDaPeca {
  forma: FormaDaBase;
  largura: number;
  profundidade: number;
  altura: number;
}

/** Medidas da peça já com a escala (e com as medidas próprias, se ela tiver). */
export function medidasDaPeca(p: Peca): MedidasDaPeca {
  const m = modeloDaPeca(p.modelo);
  const e = p.escala;
  return {
    forma: m.forma,
    largura: (p.largura ?? m.largura) * e,
    profundidade: (p.profundidade ?? m.profundidade) * e,
    altura: m.altura * e,
  };
}

const RAD = Math.PI / 180;

/** Contorno da base da peça no mapa (polígono em quadrados, sentido horário na tela). */
export function contornoDaPeca(p: Peca): Ponto[] {
  const md = medidasDaPeca(p);
  const c = Math.cos(p.giro * RAD);
  const s = Math.sin(p.giro * RAD);
  const girar = (dx: number, dy: number): Ponto => [p.x + dx * c - dy * s, p.y + dx * s + dy * c];
  if (md.forma === 'circulo') {
    const rx = md.largura / 2;
    const ry = md.profundidade / 2;
    return Array.from({ length: LADOS_DO_CIRCULO }, (_, i) => {
      const a = (i / LADOS_DO_CIRCULO) * Math.PI * 2;
      return girar(rx * Math.cos(a), ry * Math.sin(a));
    });
  }
  const w = md.largura / 2;
  const d = md.profundidade / 2;
  return [girar(-w, -d), girar(w, -d), girar(w, d), girar(-w, d)];
}

/** Segmentos do contorno, marcados com o id da peça. */
export function segmentosDaPeca(p: Peca): Segmento[] {
  const c = contornoDaPeca(p);
  return c.map((a, i) => ({ a, b: c[(i + 1) % c.length]!, oid: p.id }));
}

/** O ponto está dentro da base da peça (ou a até `folga` quadrados da borda)? */
export function pontoNaPeca(p: Peca, q: XY, folga = 0): boolean {
  const c = contornoDaPeca(p);
  let dentro = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    const [xi, yi] = c[i]!;
    const [xj, yj] = c[j]!;
    if (yi > q.y !== yj > q.y && q.x < ((xj - xi) * (q.y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  if (dentro || folga <= 0) return dentro;
  return c.some((a, i) => distanciaAoSegmento(q, a, c[(i + 1) % c.length]!) <= folga);
}

function distanciaAoSegmento(q: XY, a: Ponto, b: Ponto): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((q.x - a[0]) * dx + (q.y - a[1]) * dy) / L2)) : 0;
  return Math.hypot(q.x - (a[0] + t * dx), q.y - (a[1] + t * dy));
}

/** Peça sob o ponto: a de cima (a última colocada) primeiro. */
export function pecaEm(mapa: Mapa, q: XY, folga = 0, andar = 0): Peca | null {
  for (let i = mapa.pecas.length - 1; i >= 0; i--) {
    const p = mapa.pecas[i]!;
    if (p.andar === andar && pontoNaPeca(p, q, folga)) return p;
  }
  return null;
}

/** Giro normalizado entre 0 e 360. */
export const normalizarGiro = (g: number): number =>
  (((Math.round(g * 1000) / 1000) % 360) + 360) % 360;

/**
 * Centro que encaixa a peça no grid, nos giros de 90°: a peça fica no meio do bloco de quadrados que ocupa
 * (uma mesa de 2 × 1 cobre dois quadrados inteiros; um baú fica no meio de um quadrado). Nos outros giros,
 * o centro vai para o meio quadrado mais próximo.
 */
export function encaixarNoGrid(
  p: Pick<Peca, 'modelo' | 'escala' | 'giro' | 'largura' | 'profundidade'>,
  q: XY,
): XY {
  const md = medidasDaPeca({ ...p, id: '', x: 0, y: 0, bloqueiaVisao: false, andar: 0 });
  const g = normalizarGiro(p.giro);
  if (g % 90 !== 0) return { x: Math.round(q.x * 2) / 2, y: Math.round(q.y * 2) / 2 };
  const deitado = g % 180 !== 0;
  const w = deitado ? md.profundidade : md.largura;
  const d = deitado ? md.largura : md.profundidade;
  // A peça ocupa um bloco de n quadrados (n = lado arredondado, no mínimo 1) e fica no meio dele.
  const eixo = (v: number, lado: number): number => {
    const n = Math.max(1, Math.round(lado));
    return Math.round(v - n / 2) + n / 2;
  };
  return { x: eixo(q.x, w), y: eixo(q.y, d) };
}

/** Peça nova do modelo, no ponto. */
export function novaPeca(modeloId: string, q: XY, giro = 0): Peca {
  const m = modeloDaPeca(modeloId);
  return {
    id: novoId(),
    modelo: m.id,
    x: q.x,
    y: q.y,
    giro: normalizarGiro(giro),
    escala: 1,
    bloqueiaVisao: m.bloqueiaVisao,
    andar: 0,
  };
}

export function adicionarPeca(mapa: Mapa, p: Peca): Mapa {
  return { ...mapa, pecas: [...mapa.pecas, p] };
}

/** Altera uma peça. A escala fica entre os limites e o giro é normalizado. */
export function atualizarPeca(mapa: Mapa, id: string, mudanca: Partial<Peca>): Mapa {
  const m = { ...mudanca };
  if (m.escala !== undefined) m.escala = Math.min(ESCALA_MAXIMA, Math.max(ESCALA_MINIMA, m.escala));
  if (m.giro !== undefined) m.giro = normalizarGiro(m.giro);
  return { ...mapa, pecas: mapa.pecas.map((p) => (p.id === id ? { ...p, ...m, id } : p)) };
}

export function girarPeca(mapa: Mapa, id: string, graus: number): Mapa {
  const p = mapa.pecas.find((q) => q.id === id);
  return p ? atualizarPeca(mapa, id, { giro: p.giro + graus }) : mapa;
}

export function apagarPeca(mapa: Mapa, id: string): Mapa {
  return { ...mapa, pecas: mapa.pecas.filter((p) => p.id !== id) };
}

/** Cópia da peça ao lado dela (um quadrado à direita), com id novo. */
export function duplicarPeca(mapa: Mapa, id: string): { mapa: Mapa; pecaId: string } | null {
  const p = mapa.pecas.find((q) => q.id === id);
  if (!p) return null;
  const copia: Peca = {
    ...p,
    id: novoId(),
    x: p.x + Math.max(1, Math.round(medidasDaPeca(p).largura)),
  };
  return { mapa: adicionarPeca(mapa, copia), pecaId: copia.id };
}
