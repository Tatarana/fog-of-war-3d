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

/** Até que profundidade (em quadrados) uma parede à frente de uma miniatura a esconde. */
const PROFUNDIDADE_FOCO = 2.6;
/** Largura, para cada lado, da faixa da tela em frente à miniatura. */
const LARGURA_FOCO = 0.9;

/**
 * A parede de `a` a `b` fica entre a câmera e alguma das miniaturas (`focos`), perto o bastante para
 * escondê-la? Assim, uma miniatura num corredor estreito não some atrás da parede da frente, mesmo longe do
 * centro da tela.
 */
export function escondeFoco(
  a: XY,
  b: XY,
  focos: readonly XY[],
  azimute: number,
  elevacao: number,
): boolean {
  if (elevacao >= ELEVACAO_SEM_CORTE || !focos.length) return false;
  const ux = Math.sin(azimute);
  const uy = Math.cos(azimute);
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(L / 0.25));
  for (const f of focos)
    for (let i = 0; i <= n; i++) {
      const sx = a.x + ((b.x - a.x) * i) / n - f.x;
      const sy = a.y + ((b.y - a.y) * i) / n - f.y;
      const profundidade = sx * ux + sy * uy; // positivo = mais perto da câmera que a miniatura
      const lateral = Math.abs(sx * uy - sy * ux);
      if (profundidade > 0.3 && profundidade < PROFUNDIDADE_FOCO && lateral < LARGURA_FOCO)
        return true;
    }
  return false;
}
