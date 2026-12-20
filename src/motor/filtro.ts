/**
 * Filtro antivazamento (decisão 3 e docs/arquitetura.md §4). Roda no PC do mestre e monta o que a visão
 * player pode receber. Função pura: recebe o mapa e uma pergunta "este ponto está descoberto?".
 *
 * Regras:
 * - paredes saem cortadas em trechos, e só os trechos descobertos;
 * - porta secreta fechada sai como trecho de parede comum; trancada e secreta nunca saem;
 * - criaturas escondidas não saem; as visíveis saem sem nome;
 * - peças só saem se algum ponto da base delas estiver descoberto;
 * - luzes só saem se o ponto delas estiver descoberto;
 * - identificadores são opacos (um resumo do original com um sal da sessão), sem ordem nem contagem.
 */
import { novoId } from './mapa';
import { contornoDaPeca } from './pecas';
import type { Mapa, Miniatura, Ponto } from './tipos';
import type {
  CenaJogadores,
  LuzVista,
  MiniaturaVista,
  PecaVista,
  PortaVista,
  TrechoDeParede,
} from '../shared/protocolo';

/** Passo de amostragem ao longo das paredes, em quadrados. Um trecho sai no máximo este tanto além do visto. */
export const PASSO_DO_TRECHO = 0.25;

export interface EntradaDoFiltro {
  mapa: Mapa;
  /** O ponto (em quadrados) está descoberto para os jogadores? */
  descoberto: (x: number, y: number) => boolean;
  /** A criatura está escondida dos jogadores agora? */
  escondida: (t: Miniatura) => boolean;
  escuridaoAtiva: boolean;
  corte: CenaJogadores['corte'];
  /** Sal da sessão para os identificadores opacos. */
  sal: string;
}

/** Sal novo, para cada sessão do mestre. */
export const novoSal = (): string => novoId();

/** Resumo FNV-1a de 64 bits, em base 36: estável na sessão, sem relação visível com o original. */
export function idOpaco(sal: string, ...partes: (string | number)[]): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  const texto = `${sal}|${partes.join('|')}`;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

const arredondar = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * Trechos descobertos de um segmento, amostrando o meio de cada passo. Cada trecho vai do começo do primeiro
 * passo descoberto ao fim do último, sem passar das pontas.
 */
export function trechosDescobertos(
  a: Ponto,
  b: Ponto,
  descoberto: (x: number, y: number) => boolean,
): [Ponto, Ponto][] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  if (L === 0) return [];
  const n = Math.max(1, Math.ceil(L / PASSO_DO_TRECHO));
  const passo = L / n;
  const ponto = (s: number): Ponto => [
    arredondar(a[0] + (dx * s) / L),
    arredondar(a[1] + (dy * s) / L),
  ];
  const trechos: [Ponto, Ponto][] = [];
  let inicio: number | null = null;
  for (let i = 0; i <= n; i++) {
    const visto =
      i < n && descoberto(a[0] + (dx * (i + 0.5) * passo) / L, a[1] + (dy * (i + 0.5) * passo) / L);
    if (visto && inicio === null) inicio = i;
    if (!visto && inicio !== null) {
      trechos.push([ponto(inicio * passo), ponto(i * passo)]);
      inicio = null;
    }
  }
  return trechos;
}

export function filtrarParaJogadores(e: EntradaDoFiltro): CenaJogadores {
  const { mapa, descoberto, sal } = e;
  const brutos: Omit<TrechoDeParede, 'id'>[] = [];
  const trechos = (a: Ponto, b: Ponto, altura: number): void => {
    for (const [p, q] of trechosDescobertos(a, b, descoberto)) brutos.push({ a: p, b: q, altura });
  };

  for (const w of mapa.paredes) if (w.andar === 0) trechos(w.a, w.b, w.altura);

  const portas: PortaVista[] = [];
  for (const p of mapa.portas) {
    if (p.andar !== 0) continue;
    // Para os jogadores, a porta secreta fechada é parede comum: sai em trechos, como as outras.
    if (p.secreta && !p.aberta) {
      trechos(p.a, p.b, 2);
      continue;
    }
    if (trechosDescobertos(p.a, p.b, descoberto).length === 0) continue;
    portas.push({ id: idOpaco(sal, 'p', p.id), a: p.a, b: p.b, tipo: p.tipo, aberta: p.aberta });
  }

  const miniaturas: MiniaturaVista[] = [];
  for (const t of mapa.miniaturas) {
    if (t.andar !== 0) continue;
    if (t.lado === 'criatura' && e.escondida(t)) continue;
    const v: MiniaturaVista = {
      id: idOpaco(sal, 'm', t.id),
      lado: t.lado,
      nome: t.lado === 'jogador' ? t.nome : null,
      tamanho: t.tamanho,
      x: t.x,
      y: t.y,
      tocha: t.tocha,
      cor: t.aparencia.tipo === 'peao' ? t.aparencia.cor : '#9aa0aa',
    };
    // A foto só vai junto de uma miniatura à vista (a escondida nem entra na lista).
    if (t.aparencia.tipo === 'foto') v.foto = t.aparencia.chave;
    miniaturas.push(v);
  }

  const pecas: PecaVista[] = [];
  for (const p of mapa.pecas) {
    if (p.andar !== 0) continue;
    const pontos = [[p.x, p.y] as const, ...contornoDaPeca(p)];
    if (!pontos.some(([x, y]) => descoberto(x, y))) continue;
    const v: PecaVista = {
      id: idOpaco(sal, 'c', p.id),
      modelo: p.modelo,
      x: p.x,
      y: p.y,
      giro: p.giro,
      escala: p.escala,
    };
    if (p.largura !== undefined) v.largura = p.largura;
    if (p.profundidade !== undefined) v.profundidade = p.profundidade;
    pecas.push(v);
  }

  const luzes: LuzVista[] = mapa.luzes
    .filter((l) => l.andar === 0 && l.acesa && descoberto(l.x, l.y))
    .map((l) => ({
      id: idOpaco(sal, 'l', l.id),
      x: l.x,
      y: l.y,
      altura: l.altura,
      alcance: l.alcance,
      cor: l.cor,
    }));

  // Trechos alinhados que se encostam viram um só: uma porta secreta não pode deixar emenda na parede.
  const paredes = juntarTrechos(brutos).map((t) => ({
    ...t,
    id: idOpaco(sal, 't', t.a[0], t.a[1], t.b[0], t.b[1]),
  }));

  return {
    paredes,
    portas,
    miniaturas,
    pecas,
    luzes,
    escuridaoAtiva: e.escuridaoAtiva,
    corte: e.corte,
    tema: mapa.tema,
  };
}

/** Junta trechos de mesma altura, alinhados e encostados pela ponta. */
export function juntarTrechos(
  lista: readonly Omit<TrechoDeParede, 'id'>[],
): Omit<TrechoDeParede, 'id'>[] {
  const t = lista.map((x) => ({ ...x }));
  const perto = (p: Ponto, q: Ponto): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3;
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (let i = 0; i < t.length && !mudou; i++)
      for (let j = i + 1; j < t.length && !mudou; j++) {
        const x = t[i];
        const y = t[j];
        if (!x || !y || x.altura !== y.altura) continue;
        // Orienta para que o fim de x encoste no começo de y.
        const pares: [Ponto, Ponto, Ponto, Ponto][] = [
          [x.a, x.b, y.a, y.b],
          [x.a, x.b, y.b, y.a],
          [x.b, x.a, y.a, y.b],
          [x.b, x.a, y.b, y.a],
        ];
        for (const [xa, xb, ya, yb] of pares) {
          if (!perto(xb, ya)) continue;
          const v1 = [xb[0] - xa[0], xb[1] - xa[1]];
          const v2 = [yb[0] - ya[0], yb[1] - ya[1]];
          const cruz = (v1[0] ?? 0) * (v2[1] ?? 0) - (v1[1] ?? 0) * (v2[0] ?? 0);
          const esc = (v1[0] ?? 0) * (v2[0] ?? 0) + (v1[1] ?? 0) * (v2[1] ?? 0);
          const tamanho = Math.hypot(v1[0] ?? 0, v1[1] ?? 0) * Math.hypot(v2[0] ?? 0, v2[1] ?? 0);
          if (Math.abs(cruz) > 1e-4 * tamanho || esc <= 0) continue;
          t[i] = { a: xa, b: yb, altura: x.altura };
          t.splice(j, 1);
          mudou = true;
          break;
        }
      }
  }
  return t;
}

/**
 * Caixa (em pixels) dos pixels descobertos de uma máscara de alfa: alfa menor que o limiar. `null` se nada
 * estiver descoberto. A visão player só recebe o que cabe nesta caixa.
 */
export function caixaDescoberta(
  alfa: (i: number) => number,
  largura: number,
  altura: number,
  limiar = 128,
): { u0: number; v0: number; u1: number; v1: number } | null {
  let u0 = largura;
  let v0 = altura;
  let u1 = -1;
  let v1 = -1;
  for (let v = 0; v < altura; v++)
    for (let u = 0; u < largura; u++)
      if (alfa(v * largura + u) < limiar) {
        if (u < u0) u0 = u;
        if (u > u1) u1 = u;
        if (v < v0) v0 = v;
        if (v > v1) v1 = v;
      }
  return u1 < 0 ? null : { u0, v0, u1: u1 + 1, v1: v1 + 1 };
}
