/**
 * Leitura de imagens, parte 2c: paredes sugeridas pela borda do piso.
 *
 * A borda da máscara de piso (2b) é contornada em linhas fechadas, que são simplificadas (degraus pequenos e
 * serrilhado viram retas; curvas viram trechos retos curtos). As pontas perto de um cruzamento do grid grudam
 * nele, e as linhas retas perto de uma linha do grid se encaixam nela; diagonais de verdade ficam livres. Por
 * fim, paredes repetidas (a borda de duas salas vizinhas cai na mesma linha) viram uma só.
 */
import { CELULAS_POR_QUADRADO } from './piso';
import type { Ponto } from '../tipos';

/** Desvio máximo, em quadrados, ao simplificar o contorno. */
export const TOLERANCIA_SIMPLIFICAR = 0.3;
/** Distância máxima, em quadrados, para uma ponta grudar no grid. */
export const TOLERANCIA_GRID = 0.3;
/** Parede mais curta sugerida, em quadrados. */
export const PAREDE_MINIMA = 0.5;

type P = [number, number];

/**
 * Contornos fechados da máscara, em coordenadas de canto de célula, com o piso sempre do mesmo lado. Duas
 * salas que só se tocam pela quina ficam em contornos separados.
 */
export function contornarMascara(mascara: Uint8Array, colunas: number, linhas: number): P[][] {
  const piso = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < colunas && y < linhas && mascara[y * colunas + x] === 1;
  // Arestas da borda, orientadas com o piso à direita (y para baixo).
  const saidas = new Map<string, P[]>();
  const chave = (p: P): string => `${p[0]},${p[1]}`;
  const acrescentar = (a: P, b: P): void => {
    const k = chave(a);
    const lista = saidas.get(k);
    if (lista) lista.push(b);
    else saidas.set(k, [b]);
  };
  for (let y = 0; y < linhas; y++)
    for (let x = 0; x < colunas; x++) {
      if (!piso(x, y)) continue;
      if (!piso(x, y - 1)) acrescentar([x, y], [x + 1, y]);
      if (!piso(x + 1, y)) acrescentar([x + 1, y], [x + 1, y + 1]);
      if (!piso(x, y + 1)) acrescentar([x + 1, y + 1], [x, y + 1]);
      if (!piso(x - 1, y)) acrescentar([x, y + 1], [x, y]);
    }
  const contornos: P[][] = [];
  for (const [inicioK, lista] of saidas) {
    while (lista.length) {
      const [ix, iy] = inicioK.split(',').map(Number) as P;
      const inicio: P = [ix, iy];
      const linha: P[] = [inicio];
      let atual = inicio;
      let proximo = lista.pop() as P;
      for (let guarda = 0; guarda < 1e7; guarda++) {
        const dir: P = [proximo[0] - atual[0], proximo[1] - atual[1]];
        atual = proximo;
        if (atual[0] === inicio[0] && atual[1] === inicio[1]) break;
        linha.push(atual);
        const opcoes = saidas.get(chave(atual));
        if (!opcoes?.length) break;
        // Num cruzamento com duas saídas, vira à direita: mantém o piso de cada sala no próprio contorno.
        let escolha = 0;
        if (opcoes.length > 1) {
          const direita: P = [-dir[1], dir[0]];
          const i = opcoes.findIndex(
            (o) => o[0] - atual[0] === direita[0] && o[1] - atual[1] === direita[1],
          );
          if (i >= 0) escolha = i;
        }
        proximo = opcoes.splice(escolha, 1)[0] as P;
      }
      contornos.push(tirarColineares(linha));
    }
  }
  return contornos.filter((c) => c.length >= 3);
}

/** Tira pontos no meio de trechos retos de um contorno fechado. */
function tirarColineares(c: P[]): P[] {
  const n = c.length;
  return c.filter((p, i) => {
    const a = c[(i - 1 + n) % n] as P;
    const b = c[(i + 1) % n] as P;
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
}

function distanciaAoSegmento(p: P, a: P, b: P): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Douglas–Peucker num trecho aberto. */
function simplificarAberto(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts;
  const a = pts[0] as P;
  const b = pts[pts.length - 1] as P;
  let maior = -1;
  let indice = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distanciaAoSegmento(pts[i] as P, a, b);
    if (d > maior) {
      maior = d;
      indice = i;
    }
  }
  if (maior <= tol) return [a, b];
  const esquerda = simplificarAberto(pts.slice(0, indice + 1), tol);
  const direita = simplificarAberto(pts.slice(indice), tol);
  return [...esquerda.slice(0, -1), ...direita];
}

/** Douglas–Peucker num contorno fechado: parte nos dois pontos mais distantes entre si. */
export function simplificarContorno(c: P[], tol: number): P[] {
  if (c.length <= 4) return c;
  const a = c[0] as P;
  let longe = 0;
  let maior = -1;
  for (let i = 1; i < c.length; i++) {
    const p = c[i] as P;
    const d = Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > maior) {
      maior = d;
      longe = i;
    }
  }
  const ida = simplificarAberto(c.slice(0, longe + 1), tol);
  const volta = simplificarAberto([...c.slice(longe), a], tol);
  return [...ida.slice(0, -1), ...volta.slice(0, -1)];
}

function encaixar(v: number, tol: number): number {
  const r = Math.round(v);
  return Math.abs(v - r) <= tol ? r : v;
}

const arred = (v: number): number => Math.round(v * 1e6) / 1e6;

/**
 * Junta as paredes que caem na mesma linha horizontal ou vertical e se sobrepõem (a borda de duas salas
 * vizinhas), e tira as diagonais repetidas.
 */
export function juntarSobrepostas(segmentos: readonly [Ponto, Ponto][]): [Ponto, Ponto][] {
  const horizontais = new Map<number, [number, number][]>();
  const verticais = new Map<number, [number, number][]>();
  const outras = new Map<string, [Ponto, Ponto]>();
  for (const [a, b] of segmentos) {
    if (a[1] === b[1]) {
      const l = horizontais.get(a[1]) ?? [];
      l.push([Math.min(a[0], b[0]), Math.max(a[0], b[0])]);
      horizontais.set(a[1], l);
    } else if (a[0] === b[0]) {
      const l = verticais.get(a[0]) ?? [];
      l.push([Math.min(a[1], b[1]), Math.max(a[1], b[1])]);
      verticais.set(a[0], l);
    } else {
      const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a];
      outras.set(`${p[0]},${p[1]},${q[0]},${q[1]}`, [p, q]);
    }
  }
  const unir = (intervalos: [number, number][]): [number, number][] => {
    const ord = [...intervalos].sort((m, n) => m[0] - n[0]);
    const r: [number, number][] = [];
    for (const i of ord) {
      const ultimo = r[r.length - 1];
      if (ultimo && i[0] <= ultimo[1] + 1e-9) ultimo[1] = Math.max(ultimo[1], i[1]);
      else r.push([i[0], i[1]]);
    }
    return r;
  };
  const r: [Ponto, Ponto][] = [];
  for (const [y, l] of horizontais)
    for (const [x0, x1] of unir(l))
      r.push([
        [x0, y],
        [x1, y],
      ]);
  for (const [x, l] of verticais)
    for (const [y0, y1] of unir(l))
      r.push([
        [x, y0],
        [x, y1],
      ]);
  r.push(...outras.values());
  return r;
}

/**
 * Paredes sugeridas pela borda do piso, em quadrados. A célula (0, 0) da máscara começa no quadrado
 * (`x0`, `y0`), com `CELULAS_POR_QUADRADO` células por lado de quadrado.
 */
export function paredesDaMascara(
  mascara: Uint8Array,
  colunas: number,
  linhas: number,
  x0: number,
  y0: number,
): [Ponto, Ponto][] {
  const k = CELULAS_POR_QUADRADO;
  const segmentos: [Ponto, Ponto][] = [];
  for (const contorno of contornarMascara(mascara, colunas, linhas)) {
    const emQuadrados = contorno.map((p): P => [x0 + p[0] / k, y0 + p[1] / k]);
    const simples = simplificarContorno(emQuadrados, TOLERANCIA_SIMPLIFICAR);
    const encaixado = simples.map((p): P => [
      arred(encaixar(p[0], TOLERANCIA_GRID)),
      arred(encaixar(p[1], TOLERANCIA_GRID)),
    ]);
    for (let i = 0; i < encaixado.length; i++) {
      const a = encaixado[i] as P;
      const b = encaixado[(i + 1) % encaixado.length] as P;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < PAREDE_MINIMA) continue;
      segmentos.push([a, b]);
    }
  }
  return juntarSobrepostas(segmentos);
}
