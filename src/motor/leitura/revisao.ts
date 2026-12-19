/**
 * Leitura de imagens, parte 2d: apoio à revisão das sugestões.
 *
 * - Grupos: paredes ligadas pelas pontas formam um grupo (o contorno de uma sala, uma caixinha), para o mestre
 *   aceitar ou descartar de uma vez.
 * - Duvidosas: paredes curtas, fora do grid ou de grupos pequenos (uma mesa, um pilar, uma mancha) aparecem
 *   destacadas.
 * - Portas: aberturas estreitas numa linha de parede, com piso dos dois lados, viram portas sugeridas.
 */
import { adicionarParedes, inserirPorta } from '../edicao';
import { CELULAS_POR_QUADRADO, type Celulas } from './piso';
import type { Mapa, Ponto } from '../tipos';

type Segmento = readonly [Ponto, Ponto];

const chave = (p: Ponto): string => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;

/** Índice do grupo de cada parede: paredes que compartilham uma ponta ficam no mesmo grupo. */
export function gruposDeParedes(paredes: readonly Segmento[]): number[] {
  const pai = paredes.map((_, i) => i);
  const raiz = (i: number): number => {
    let r = i;
    while (pai[r] !== r) r = pai[r] ?? r;
    let j = i;
    while (pai[j] !== r) {
      const prox = pai[j] ?? r;
      pai[j] = r;
      j = prox;
    }
    return r;
  };
  const dono = new Map<string, number>();
  paredes.forEach(([a, b], i) => {
    for (const p of [a, b]) {
      const k = chave(p);
      const outro = dono.get(k);
      if (outro === undefined) dono.set(k, i);
      else pai[raiz(i)] = raiz(outro);
    }
  });
  const ids = new Map<number, number>();
  return paredes.map((_, i) => {
    const r = raiz(i);
    if (!ids.has(r)) ids.set(r, ids.size);
    return ids.get(r) ?? 0;
  });
}

/** Grupo menor que isto (área da caixa, em quadrados²) é provavelmente um móvel ou uma mancha. */
export const AREA_DE_GRUPO_PEQUENO = 2.5;

/**
 * Paredes duvidosas: curtas (menos de 1 quadrado), com ponta fora do grid ou de um grupo pequeno.
 * `grupos` vem de `gruposDeParedes`.
 */
export function paredesDuvidosas(
  paredes: readonly Segmento[],
  grupos: readonly number[],
): boolean[] {
  const caixa = new Map<number, [number, number, number, number]>();
  paredes.forEach(([a, b], i) => {
    const g = grupos[i] ?? 0;
    const c = caixa.get(g) ?? [Infinity, Infinity, -Infinity, -Infinity];
    caixa.set(g, [
      Math.min(c[0], a[0], b[0]),
      Math.min(c[1], a[1], b[1]),
      Math.max(c[2], a[0], b[0]),
      Math.max(c[3], a[1], b[1]),
    ]);
  });
  const foraDoGrid = (p: Ponto): boolean => !Number.isInteger(p[0]) || !Number.isInteger(p[1]);
  return paredes.map(([a, b], i) => {
    const c = caixa.get(grupos[i] ?? 0);
    const area = c ? (c[2] - c[0]) * (c[3] - c[1]) : Infinity;
    return (
      Math.hypot(b[0] - a[0], b[1] - a[1]) < 1 ||
      (foraDoGrid(a) && foraDoGrid(b)) ||
      area < AREA_DE_GRUPO_PEQUENO
    );
  });
}

/** Abertura mais larga que ainda vira porta sugerida, em quadrados. */
export const ABERTURA_MAXIMA_DE_PORTA = 2;

/** A célula sob o ponto (em quadrados) é piso? */
function ehPiso(c: Celulas, mascara: Uint8Array, x: number, y: number): boolean {
  const cx = Math.floor((x - c.x0) * CELULAS_POR_QUADRADO);
  const cy = Math.floor((y - c.y0) * CELULAS_POR_QUADRADO);
  if (cx < 0 || cy < 0 || cx >= c.colunas || cy >= c.linhas) return false;
  return mascara[cy * c.colunas + cx] === 1;
}

/**
 * Portas sugeridas: entre duas pontas de parede na mesma linha horizontal ou vertical, a até
 * `ABERTURA_MAXIMA_DE_PORTA` quadrados, sem parede no meio e com piso dos dois lados da abertura (é por ali que
 * se passa de uma sala para um corredor). Cada porta vai de uma ponta à outra.
 */
export function portasSugeridas(
  paredes: readonly Segmento[],
  c: Celulas,
  mascara: Uint8Array,
): [Ponto, Ponto][] {
  const pontas = new Map<string, Ponto>();
  for (const [a, b] of paredes) for (const p of [a, b]) pontas.set(chave(p), p);
  const lista = [...pontas.values()];
  const cobre = (p: Ponto, q: Ponto): boolean => {
    // Alguma parede passa pelo meio da abertura?
    const m: Ponto = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    return paredes.some(([a, b]) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      if (!l2) return false;
      const t = ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / l2;
      if (t < 0 || t > 1) return false;
      return Math.hypot(a[0] + t * dx - m[0], a[1] + t * dy - m[1]) < 1e-6;
    });
  };
  const portas: [Ponto, Ponto][] = [];
  const usadas = new Set<string>();
  for (let i = 0; i < lista.length; i++)
    for (let j = i + 1; j < lista.length; j++) {
      const p = lista[i] as Ponto;
      const q = lista[j] as Ponto;
      const horizontal = p[1] === q[1];
      if (!horizontal && p[0] !== q[0]) continue;
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < 0.5 || d > ABERTURA_MAXIMA_DE_PORTA + 1e-9) continue;
      if (cobre(p, q)) continue;
      const mx = (p[0] + q[0]) / 2;
      const my = (p[1] + q[1]) / 2;
      const lado = 0.4;
      const [l1, l2]: [Ponto, Ponto] = horizontal
        ? [
            [mx, my - lado],
            [mx, my + lado],
          ]
        : [
            [mx - lado, my],
            [mx + lado, my],
          ];
      if (!ehPiso(c, mascara, l1[0], l1[1]) || !ehPiso(c, mascara, l2[0], l2[1])) continue;
      // Uma ponta só abre uma porta (a mais próxima).
      const k = `${chave(p)}|${chave(q)}`;
      if (usadas.has(k)) continue;
      usadas.add(k);
      portas.push([p, q]);
    }
  // Se uma ponta ficou em duas portas, fica a mais curta.
  portas.sort((m, n) => dist(m) - dist(n));
  const ocupadas = new Set<string>();
  return portas.filter(([p, q]) => {
    if (ocupadas.has(chave(p)) || ocupadas.has(chave(q))) return false;
    ocupadas.add(chave(p));
    ocupadas.add(chave(q));
    return true;
  });
}

const dist = ([p, q]: readonly [Ponto, Ponto]): number => Math.hypot(q[0] - p[0], q[1] - p[1]);

/**
 * Acrescenta ao mapa uma porta sugerida: fecha a abertura com uma parede e põe nela uma porta de largura
 * normal, centrada; o que sobra da abertura fica parede.
 */
export function aplicarPortaSugerida(mapa: Mapa, p: Ponto, q: Ponto): Mapa {
  const comParede = adicionarParedes(mapa, [[p, q]]);
  const nova = comParede.paredes.find((w) => !mapa.paredes.some((v) => v.id === w.id));
  if (!nova) return mapa;
  const r = inserirPorta(comParede, nova.id, { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2 });
  return r ? r.mapa : comParede;
}
