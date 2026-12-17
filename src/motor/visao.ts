/**
 * Ponte entre o formato do mapa e a geometria da visão.
 */
import type { Mapa, Segmento } from './tipos';

/**
 * O que bloqueia visão e luz num andar: paredes e portas fechadas (inclusive as secretas).
 * As peças que bloqueiam a visão entram na etapa 3, junto com o catálogo e o contorno de cada modelo.
 */
export function bloqueadoresDoMapa(mapa: Mapa, andar = 0): Segmento[] {
  return [
    ...mapa.paredes.filter((p) => p.andar === andar).map(({ a, b }) => ({ a, b })),
    ...mapa.portas.filter((p) => p.andar === andar && !p.aberta).map(({ a, b }) => ({ a, b })),
  ];
}
