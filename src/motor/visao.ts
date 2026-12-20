/**
 * Ponte entre o formato do mapa e a geometria da visão.
 */
import { segmentosDaPeca } from './pecas';
import type { Mapa, Porta, Segmento } from './tipos';

/** A porta bloqueia a visão? Aberta, nunca; grade e janela deixam ver através mesmo fechadas. */
export const portaBloqueiaVisao = (p: Porta): boolean =>
  !p.aberta && p.tipo !== 'grade' && p.tipo !== 'janela';

/**
 * O que bloqueia visão e luz num andar: paredes, portas fechadas (inclusive as secretas) e o contorno das
 * peças marcadas para bloquear a visão.
 */
export function bloqueadoresDoMapa(mapa: Mapa, andar = 0): Segmento[] {
  return [
    ...mapa.paredes.filter((p) => p.andar === andar).map(({ a, b }) => ({ a, b })),
    ...mapa.portas
      .filter((p) => p.andar === andar && portaBloqueiaVisao(p))
      .map(({ a, b }) => ({ a, b })),
    ...mapa.pecas.filter((p) => p.andar === andar && p.bloqueiaVisao).flatMap(segmentosDaPeca),
  ];
}
