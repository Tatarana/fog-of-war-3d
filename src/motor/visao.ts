/**
 * Ponte entre o formato do mapa e a geometria da visão.
 */
import type { Mapa, Porta, Segmento } from './tipos';

/** A porta bloqueia a visão? Aberta, nunca; grade e janela deixam ver através mesmo fechadas. */
export const portaBloqueiaVisao = (p: Porta): boolean =>
  !p.aberta && p.tipo !== 'grade' && p.tipo !== 'janela';

/**
 * O que bloqueia visão e luz num andar: paredes e portas fechadas (inclusive as secretas).
 * As peças que bloqueiam a visão entram na etapa 3, junto com o catálogo e o contorno de cada modelo.
 */
export function bloqueadoresDoMapa(mapa: Mapa, andar = 0): Segmento[] {
  return [
    ...mapa.paredes.filter((p) => p.andar === andar).map(({ a, b }) => ({ a, b })),
    ...mapa.portas
      .filter((p) => p.andar === andar && portaBloqueiaVisao(p))
      .map(({ a, b }) => ({ a, b })),
  ];
}
