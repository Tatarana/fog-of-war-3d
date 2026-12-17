/**
 * Matemática da câmera da mesa, sem Three.js: vista isométrica estilo Diablo ou vista de cima, com giro em
 * passos de 90° (docs/arquitetura.md §2). Mundo 3D: X = x do mapa, Z = y do mapa, Y para cima.
 */

export type Vista = 'isometrica' | 'cima';

/** Inclinação da isométrica clássica: arctan(1/√2) ≈ 35,26°. */
export const ELEVACAO_ISOMETRICA = Math.atan(1 / Math.SQRT2);

/** Quase 90°: exatamente 90° deixaria a direção "para cima" da tela indefinida. */
export const ELEVACAO_CIMA = Math.PI / 2 - 1e-4;

/** Azimute inicial da isométrica: a câmera olha a partir do canto inferior direito do mapa. */
export const AZIMUTE_INICIAL = Math.PI / 4;

export const PASSO_DE_GIRO = Math.PI / 2;

export const ZOOM_MINIMO = 0.15;
export const ZOOM_MAXIMO = 12;

export interface EstadoCamera {
  alvoX: number;
  alvoZ: number;
  /** Ângulo em torno do eixo vertical, em radianos. */
  azimute: number;
  /** Ângulo acima do chão, em radianos. */
  elevacao: number;
  zoom: number;
}

export type Vetor = [number, number, number];

export const limitarZoom = (z: number): number => Math.min(ZOOM_MAXIMO, Math.max(ZOOM_MINIMO, z));

export function elevacaoDaVista(v: Vista): number {
  return v === 'cima' ? ELEVACAO_CIMA : ELEVACAO_ISOMETRICA;
}

/** Posição da câmera, a `distancia` do alvo, na direção dada pelo azimute e pela elevação. */
export function posicaoDaCamera(e: EstadoCamera, distancia: number): Vetor {
  const h = Math.cos(e.elevacao) * distancia;
  return [
    e.alvoX + h * Math.sin(e.azimute),
    Math.sin(e.elevacao) * distancia,
    e.alvoZ + h * Math.cos(e.azimute),
  ];
}

/**
 * Direção "para cima" da tela. Calculada a partir do azimute, e não fixa em +Y, para a vista de cima manter
 * o giro escolhido e não virar de repente.
 */
export function cimaDaCamera(e: EstadoCamera): Vetor {
  const s = Math.sin(e.elevacao);
  const c = Math.cos(e.elevacao);
  return [-s * Math.sin(e.azimute), c, -s * Math.cos(e.azimute)];
}

/** Ângulo equivalente a `alvo` mais próximo de `de`, para a animação girar pelo caminho curto. */
export function anguloMaisProximo(de: number, alvo: number): number {
  const TAU = 2 * Math.PI;
  let d = (alvo - de) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return de + d;
}

/** Suavização da animação (começa e termina devagar). */
export const suavizar = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Interpola dois estados; `t` de 0 a 1. Os ângulos de `b` já devem estar ajustados com `anguloMaisProximo`. */
export function interpolar(a: EstadoCamera, b: EstadoCamera, t: number): EstadoCamera {
  const k = suavizar(Math.min(1, Math.max(0, t)));
  const mix = (x: number, y: number): number => x + (y - x) * k;
  return {
    alvoX: mix(a.alvoX, b.alvoX),
    alvoZ: mix(a.alvoZ, b.alvoZ),
    azimute: mix(a.azimute, b.azimute),
    elevacao: mix(a.elevacao, b.elevacao),
    // Zoom interpolado em escala logarítmica, para aproximar e afastar no mesmo ritmo.
    zoom: Math.exp(mix(Math.log(a.zoom), Math.log(b.zoom))),
  };
}

/** Arredonda o azimute para o passo de 90° mais próximo, partindo do azimute inicial. */
/**
 * Desvio do azimute em cada vista: a isométrica olha pela diagonal do grid; a de cima deixa as linhas do grid
 * retas na tela, o que facilita alinhar e traçar.
 */
export const desvioDaVista = (v: Vista): number => (v === 'cima' ? 0 : AZIMUTE_INICIAL);

/** Arredonda o azimute para o passo de 90° mais próximo da vista. */
export function azimuteNoPasso(az: number, v: Vista = 'isometrica'): number {
  const d = desvioDaVista(v);
  return d + Math.round((az - d) / PASSO_DE_GIRO) * PASSO_DE_GIRO;
}

/** Qual dos quatro giros (0 a 3) o azimute representa na vista. */
export function indiceDoGiro(az: number, v: Vista): number {
  const k = Math.round((az - desvioDaVista(v)) / PASSO_DE_GIRO);
  return ((k % 4) + 4) % 4;
}

/** Azimute equivalente ao trocar de vista, mantendo o mesmo giro. */
export function azimuteAoTrocarDeVista(az: number, de: Vista, para: Vista): number {
  return azimuteNoPasso(az, de) - desvioDaVista(de) + desvioDaVista(para);
}
