/**
 * Corte das paredes da frente (decisão 9): na vista isométrica, as paredes entre a câmera e o centro da
 * tela tapariam a sala. O mestre escolhe entre desenhá-las rebaixadas ou transparentes.
 */
import type { XY } from '../motor';

export type ModoCorte = 'rebaixadas' | 'transparentes';

/** Altura da parede rebaixada, em quadrados: dá para ver onde ela está sem tapar nada. */
export const ALTURA_REBAIXADA = 0.25;

/** Acima desta inclinação (vista de cima), nenhuma parede tapa o piso. */
const ELEVACAO_SEM_CORTE = (80 * Math.PI) / 180;

/** Folga, em quadrados: a parede que passa pelo centro da tela continua inteira. */
const FOLGA = 0.5;

/**
 * A parede está na frente do centro da tela, do lado da câmera? `meio` é o meio da parede; `alvo`, o
 * centro da tela no chão; o azimute é o da câmera.
 */
export function naFrente(meio: XY, alvo: XY, azimute: number, elevacao: number): boolean {
  if (elevacao >= ELEVACAO_SEM_CORTE) return false;
  const d = (meio.x - alvo.x) * Math.sin(azimute) + (meio.y - alvo.y) * Math.cos(azimute);
  return d > FOLGA;
}
