/**
 * Gabarito da masmorra de exemplo e comparação de uma planta com ele (etapa 6): os critérios do MVP.
 */
import {
  EXEMPLO_AREAS,
  EXEMPLO_PORTAS,
  lerPisoDesenhado,
  type Mapa,
  type Ponto,
} from '../../src/motor';

export const LARGURA_EXEMPLO = 28;
export const ALTURA_EXEMPLO = 22;

const arestaH = (x: number, y: number): string => `h${x},${y}`;
const arestaV = (x: number, y: number): string => `v${x},${y}`;

/** Arestas unitárias cobertas por um segmento reto no grid (pontas arredondadas). */
export function arestas(a: Ponto, b: Ponto): string[] {
  const [ax, ay, bx, by] = [a[0], a[1], b[0], b[1]].map((v) => Math.round(v * 2) / 2);
  const r: string[] = [];
  if (ay === by)
    for (let x = Math.min(ax!, bx!); x < Math.max(ax!, bx!) - 1e-9; x++) r.push(arestaH(x, ay!));
  else if (ax === bx)
    for (let y = Math.min(ay!, by!); y < Math.max(ay!, by!) - 1e-9; y++) r.push(arestaV(ax!, y));
  return r;
}

export interface Gabarito {
  largura: number;
  altura: number;
  piso: Set<string>;
  paredes: Set<string>;
  portas: Set<string>;
}

export function gabaritoDoExemplo(): Gabarito {
  const piso = new Set<string>();
  const paredes = new Set<string>();
  const portas = new Set<string>();
  for (const [x, y, w, h] of EXEMPLO_AREAS) {
    for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) piso.add(`${i},${j}`);
    for (let i = x; i < x + w; i++) {
      paredes.add(arestaH(i, y));
      paredes.add(arestaH(i, y + h));
    }
    for (let j = y; j < y + h; j++) {
      paredes.add(arestaV(x, j));
      paredes.add(arestaV(x + w, j));
    }
  }
  for (const [x, y, vertical] of EXEMPLO_PORTAS) {
    const k = vertical ? arestaV(x, y - 0.5) : arestaH(x - 0.5, y);
    portas.add(k);
    paredes.delete(k);
  }
  return { largura: LARGURA_EXEMPLO, altura: ALTURA_EXEMPLO, piso, paredes, portas };
}

export interface Avaliacao {
  tamanhoCerto: boolean;
  /** Fração dos quadrados do mapa (piso ou vazio) que bate com o gabarito. */
  quadradosCertos: number;
  /** 1 − (piso faltando + piso sobrando) / piso do gabarito: o critério de 98% do MVP. */
  pisoCerto: number;
  pisoFaltando: number;
  pisoSobrando: number;
  portasCertas: number;
  portasFaltando: string[];
  portasInventadas: string[];
  paredesFaltando: string[];
  paredesSobrando: string[];
  passou: boolean;
}

export function avaliar(m: Mapa, g: Gabarito): Avaliacao {
  const tamanhoCerto = m.largura === g.largura && m.altura === g.altura;
  const bits = lerPisoDesenhado(m);
  let certos = 0;
  let faltando = 0;
  let sobrando = 0;
  for (let y = 0; y < g.altura; y++)
    for (let x = 0; x < g.largura; x++) {
      const esperado = g.piso.has(`${x},${y}`);
      const tem = x < m.largura && y < m.altura && bits[y * m.largura + x] === 1;
      if (esperado === tem) certos++;
      else if (esperado) faltando++;
      else sobrando++;
    }
  const portas = new Set(m.portas.flatMap((p) => arestas(p.a, p.b)));
  const paredes = new Set(m.paredes.flatMap((w) => arestas(w.a, w.b)));
  const portasFaltando = [...g.portas].filter((k) => !portas.has(k));
  const portasInventadas = [...portas].filter((k) => !g.portas.has(k));
  const paredesFaltando = [...g.paredes].filter((k) => !paredes.has(k));
  const paredesSobrando = [...paredes].filter((k) => !g.paredes.has(k));
  const quadradosCertos = certos / (g.largura * g.altura);
  const pisoCerto = 1 - (faltando + sobrando) / g.piso.size;
  return {
    tamanhoCerto,
    quadradosCertos,
    pisoCerto,
    pisoFaltando: faltando,
    pisoSobrando: sobrando,
    portasCertas: g.portas.size - portasFaltando.length,
    portasFaltando,
    portasInventadas,
    paredesFaltando,
    paredesSobrando,
    passou: tamanhoCerto && pisoCerto >= 0.98 && !portasFaltando.length && !portasInventadas.length,
  };
}
