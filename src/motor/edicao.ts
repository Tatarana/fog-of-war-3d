/**
 * Edição de paredes e portas (docs/arquitetura.md §7, ferramentas do mestre). Funções puras: recebem um mapa
 * e devolvem outro, sem alterar o original, para o histórico de desfazer guardar cada passo.
 *
 * Uma porta é um trecho próprio, encaixado num vão da parede: inserir uma porta corta a parede em duas.
 * Assim, porta aberta vira passagem sem nenhum cálculo extra na visão.
 */
import { distanciaAoSegmento } from './geometria';
import { ALTURA_PAREDE_PADRAO, novoId } from './mapa';
import type { Mapa, Parede, Ponto, Porta, TipoPorta, XY } from './tipos';

/** Comprimento mínimo de uma parede, em quadrados. Menos que isso é um clique duplo sem querer. */
export const COMPRIMENTO_MINIMO = 0.05;

/** Largura padrão de uma porta, em quadrados (5 pés). */
export const LARGURA_PORTA = 1;

/** Pontas a menos que isto (em quadrados) são o mesmo ponto. */
const MESMO_PONTO = 1e-3;

export type TipoElemento = 'parede' | 'porta';

/** Uma ponta de parede ou de porta. */
export interface RefPonta {
  tipo: TipoElemento;
  id: string;
  ponta: 'a' | 'b';
}

const distancia = (p: Ponto, q: Ponto): number => Math.hypot(p[0] - q[0], p[1] - q[1]);
const mesmoPonto = (p: Ponto, q: Ponto): boolean => distancia(p, q) <= MESMO_PONTO;
const xy = (p: Ponto): XY => ({ x: p[0], y: p[1] });

/** Arredonda para evitar ruído de ponto flutuante nas coordenadas salvas. */
const limpar = (v: number): number => Math.round(v * 1e6) / 1e6;
const pontoLimpo = (p: Ponto): Ponto => [limpar(p[0]), limpar(p[1])];

/** Tira a marca de parede automática (etapa 6): o que o mestre mexe não é refeito pelo agente. */
function semAuto<T extends Parede | Porta>(el: T): T {
  if (!('auto' in el)) return el;
  const resto: Partial<Parede> = { ...el };
  delete resto.auto;
  return resto as T;
}

export function novaParede(a: Ponto, b: Ponto, modelo?: Partial<Parede>): Parede {
  return {
    altura: ALTURA_PAREDE_PADRAO,
    material: 'pedra',
    andar: 0,
    ...modelo,
    id: novoId(),
    a: pontoLimpo(a),
    b: pontoLimpo(b),
  };
}

// ---------- Traçar ----------

/** Segmentos de uma sequência de pontos; `fechar` liga o último ao primeiro. */
export function segmentosDaSequencia(pontos: readonly Ponto[], fechar = false): [Ponto, Ponto][] {
  const s: [Ponto, Ponto][] = [];
  for (let i = 1; i < pontos.length; i++) s.push([pontos[i - 1] as Ponto, pontos[i] as Ponto]);
  const primeiro = pontos[0];
  const ultimo = pontos[pontos.length - 1];
  if (fechar && pontos.length > 2 && primeiro && ultimo) s.push([ultimo, primeiro]);
  return s;
}

/** As quatro paredes de uma sala retangular com cantos opostos `a` e `b`. */
export function segmentosDoRetangulo(a: Ponto, b: Ponto): [Ponto, Ponto][] {
  if (Math.abs(a[0] - b[0]) < COMPRIMENTO_MINIMO || Math.abs(a[1] - b[1]) < COMPRIMENTO_MINIMO)
    return [];
  const c: Ponto[] = [a, [b[0], a[1]], b, [a[0], b[1]]];
  return segmentosDaSequencia(c, true);
}

/** Acrescenta paredes, ignorando as curtas demais e as que repetem uma existente. */
export function adicionarParedes(mapa: Mapa, segmentos: readonly [Ponto, Ponto][]): Mapa {
  const paredes = [...mapa.paredes];
  for (const [a, b] of segmentos) {
    if (distancia(a, b) < COMPRIMENTO_MINIMO) continue;
    const repetida = paredes.some(
      (p) =>
        (mesmoPonto(p.a, a) && mesmoPonto(p.b, b)) || (mesmoPonto(p.a, b) && mesmoPonto(p.b, a)),
    );
    if (!repetida) paredes.push(novaParede(a, b));
  }
  return { ...mapa, paredes };
}

// ---------- Ímã ----------

export interface OpcoesIma {
  /** Grudar nos cruzamentos do grid. */
  grid: boolean;
  /** Distância, em quadrados, até onde uma ponta existente atrai o cursor. */
  raio: number;
}

export type TipoAjuste = 'ponta' | 'grid' | 'livre';

/**
 * Ponto ajustado para o traçado: gruda numa ponta existente, se houver uma perto; senão, no cruzamento do
 * grid mais próximo; senão, fica onde está.
 */
export function ajustarPonto(mapa: Mapa, p: XY, op: OpcoesIma): { ponto: Ponto; tipo: TipoAjuste } {
  const ponta = pontaMaisProxima(mapa, p, op.raio);
  if (ponta) return { ponto: ponta.ponto, tipo: 'ponta' };
  if (op.grid) return { ponto: [Math.round(p.x), Math.round(p.y)], tipo: 'grid' };
  return { ponto: pontoLimpo([p.x, p.y]), tipo: 'livre' };
}

// ---------- Pontas ----------

function* todasAsPontas(mapa: Mapa): Generator<{ ref: RefPonta; ponto: Ponto }> {
  for (const p of mapa.paredes) {
    yield { ref: { tipo: 'parede', id: p.id, ponta: 'a' }, ponto: p.a };
    yield { ref: { tipo: 'parede', id: p.id, ponta: 'b' }, ponto: p.b };
  }
  for (const p of mapa.portas) {
    yield { ref: { tipo: 'porta', id: p.id, ponta: 'a' }, ponto: p.a };
    yield { ref: { tipo: 'porta', id: p.id, ponta: 'b' }, ponto: p.b };
  }
}

/** Todas as pontas (de paredes e portas) que estão exatamente em `p`. */
export function pontasNoPonto(mapa: Mapa, p: Ponto): RefPonta[] {
  return [...todasAsPontas(mapa)].filter((q) => mesmoPonto(q.ponto, p)).map((q) => q.ref);
}

/** A ponta mais próxima de `p`, dentro do raio, com todas as que coincidem com ela. */
export function pontaMaisProxima(
  mapa: Mapa,
  p: XY,
  raio: number,
): { ponto: Ponto; refs: RefPonta[] } | null {
  let melhor: Ponto | null = null;
  let d = raio;
  for (const q of todasAsPontas(mapa)) {
    const dq = Math.hypot(q.ponto[0] - p.x, q.ponto[1] - p.y);
    if (dq <= d) {
      d = dq;
      melhor = q.ponto;
    }
  }
  return melhor ? { ponto: melhor, refs: pontasNoPonto(mapa, melhor) } : null;
}

/** Move as pontas indicadas para `novo`. Paredes e portas ligadas por essa ponta vão juntas. */
export function moverPontas(mapa: Mapa, refs: readonly RefPonta[], novo: Ponto): Mapa {
  const n = pontoLimpo(novo);
  const mover = <T extends Parede | Porta>(lista: T[], tipo: TipoElemento): T[] =>
    lista.map((el) => {
      let r = el;
      for (const ref of refs)
        // A parede que o mestre mexe deixa de ser automática (etapa 6): o agente não a refaz.
        if (ref.tipo === tipo && ref.id === el.id) r = semAuto({ ...r, [ref.ponta]: n });
      return r;
    });
  const paredes = mover(mapa.paredes, 'parede').filter(
    (p) => distancia(p.a, p.b) >= COMPRIMENTO_MINIMO,
  );
  const portas = mover(mapa.portas, 'porta').filter(
    (p) => distancia(p.a, p.b) >= COMPRIMENTO_MINIMO,
  );
  return { ...mapa, paredes, portas };
}

// ---------- Seleção ----------

export interface ElementoProximo {
  tipo: TipoElemento;
  id: string;
  distancia: number;
}

/** Parede ou porta mais próxima de `p`, dentro do raio. Em empate, a porta ganha (ela fica na parede). */
export function elementoMaisProximo(mapa: Mapa, p: XY, raio: number): ElementoProximo | null {
  let melhor: ElementoProximo | null = null;
  const considerar = (tipo: TipoElemento, id: string, a: Ponto, b: Ponto): void => {
    const d = distanciaAoSegmento(p, a, b);
    const folga = tipo === 'porta' ? 1e-3 : 0;
    if (d <= raio && (!melhor || d - folga < melhor.distancia)) melhor = { tipo, id, distancia: d };
  };
  for (const w of mapa.paredes) considerar('parede', w.id, w.a, w.b);
  for (const w of mapa.portas) considerar('porta', w.id, w.a, w.b);
  return melhor;
}

export function apagar(mapa: Mapa, tipo: TipoElemento, id: string): Mapa {
  return tipo === 'parede'
    ? { ...mapa, paredes: mapa.paredes.filter((p) => p.id !== id) }
    : { ...mapa, portas: mapa.portas.filter((p) => p.id !== id) };
}

export function atualizarParede(mapa: Mapa, id: string, mudanca: Partial<Parede>): Mapa {
  return {
    ...mapa,
    paredes: mapa.paredes.map((p) => (p.id === id ? semAuto({ ...p, ...mudanca, id }) : p)),
  };
}

export function atualizarPorta(mapa: Mapa, id: string, mudanca: Partial<Porta>): Mapa {
  return {
    ...mapa,
    portas: mapa.portas.map((p) => (p.id === id ? { ...p, ...mudanca, id } : p)),
  };
}

export function alternarPorta(mapa: Mapa, id: string): Mapa {
  const p = mapa.portas.find((q) => q.id === id);
  return p ? atualizarPorta(mapa, id, { aberta: !p.aberta }) : mapa;
}

// ---------- Dividir e juntar ----------

/** Posição de `p` projetado na reta da parede, em quadrados a partir da ponta A. */
function projetar(w: { a: Ponto; b: Ponto }, p: XY): { s: number; comprimento: number } {
  const dx = w.b[0] - w.a[0];
  const dy = w.b[1] - w.a[1];
  const comprimento = Math.hypot(dx, dy);
  const s = comprimento ? ((p.x - w.a[0]) * dx + (p.y - w.a[1]) * dy) / comprimento : 0;
  return { s, comprimento };
}

const pontoNaParede = (w: { a: Ponto; b: Ponto }, s: number, comprimento: number): Ponto => {
  const k = comprimento ? s / comprimento : 0;
  return [w.a[0] + (w.b[0] - w.a[0]) * k, w.a[1] + (w.b[1] - w.a[1]) * k];
};

/** Divide a parede no ponto mais próximo de `p`. Devolve o mesmo mapa se o ponto cair numa das pontas. */
export function dividirParede(mapa: Mapa, id: string, p: XY): Mapa {
  const w = mapa.paredes.find((q) => q.id === id);
  if (!w) return mapa;
  const { s, comprimento } = projetar(w, p);
  if (s < COMPRIMENTO_MINIMO || s > comprimento - COMPRIMENTO_MINIMO) return mapa;
  const meio = pontoNaParede(w, s, comprimento);
  const partes = [novaParede(w.a, meio, w), novaParede(meio, w.b, w)];
  return { ...mapa, paredes: mapa.paredes.flatMap((q) => (q.id === id ? partes : [q])) };
}

/**
 * Junta as duas paredes alinhadas que se encontram em `p` numa só. Devolve `null` se não houver exatamente
 * duas paredes ali (e nenhuma porta), ou se elas fizerem uma curva.
 */
export function juntarNoPonto(mapa: Mapa, p: Ponto): Mapa | null {
  const refs = pontasNoPonto(mapa, p);
  if (refs.length !== 2 || refs.some((r) => r.tipo !== 'parede')) return null;
  const [r1, r2] = refs as [RefPonta, RefPonta];
  const w1 = mapa.paredes.find((q) => q.id === r1.id);
  const w2 = mapa.paredes.find((q) => q.id === r2.id);
  if (!w1 || !w2 || w1 === w2) return null;
  const longe1 = r1.ponta === 'a' ? w1.b : w1.a;
  const longe2 = r2.ponta === 'a' ? w2.b : w2.a;
  const v1: Ponto = [p[0] - longe1[0], p[1] - longe1[1]];
  const v2: Ponto = [longe2[0] - p[0], longe2[1] - p[1]];
  const cruz = v1[0] * v2[1] - v1[1] * v2[0];
  const escalar = v1[0] * v2[0] + v1[1] * v2[1];
  if (Math.abs(cruz) > 1e-3 * Math.hypot(...v1) * Math.hypot(...v2) || escalar <= 0) return null;
  const junta = novaParede(longe1, longe2, w1);
  return {
    ...mapa,
    paredes: [...mapa.paredes.filter((q) => q.id !== w1.id && q.id !== w2.id), junta],
  };
}

// ---------- Portas ----------

/**
 * Onde a porta ficaria se o mestre clicasse em `p` sobre a parede: centrada no meio quadrado mais próximo
 * e sempre inteira dentro da parede. Parede mais curta que a porta vira porta inteira.
 */
export function vaoDaPorta(
  w: { a: Ponto; b: Ponto },
  p: XY,
  largura = LARGURA_PORTA,
): [Ponto, Ponto] | null {
  const { s, comprimento } = projetar(w, p);
  if (comprimento < COMPRIMENTO_MINIMO) return null;
  if (comprimento <= largura + COMPRIMENTO_MINIMO) return [w.a, w.b];
  const meia = largura / 2;
  const centro = Math.min(comprimento - meia, Math.max(meia, Math.round(s * 2) / 2));
  return [
    pontoNaParede(w, centro - meia, comprimento),
    pontoNaParede(w, centro + meia, comprimento),
  ];
}

/** Insere uma porta na parede, cortando a parede em volta do vão. */
export function inserirPorta(
  mapa: Mapa,
  paredeId: string,
  p: XY,
  tipo: TipoPorta = 'madeira',
  largura = LARGURA_PORTA,
): { mapa: Mapa; portaId: string } | null {
  const w = mapa.paredes.find((q) => q.id === paredeId);
  if (!w) return null;
  const vao = vaoDaPorta(w, p, largura);
  if (!vao) return null;
  const [d1, d2] = vao;
  const porta: Porta = {
    id: novoId(),
    a: pontoLimpo(d1),
    b: pontoLimpo(d2),
    tipo,
    aberta: false,
    trancada: false,
    secreta: false,
    andar: w.andar,
  };
  const sobras = [
    distancia(w.a, d1) >= COMPRIMENTO_MINIMO ? novaParede(w.a, d1, w) : null,
    distancia(d2, w.b) >= COMPRIMENTO_MINIMO ? novaParede(d2, w.b, w) : null,
  ].filter((q): q is Parede => !!q);
  return {
    mapa: {
      ...mapa,
      paredes: mapa.paredes.flatMap((q) => (q.id === paredeId ? sobras : [q])),
      portas: [...mapa.portas, porta],
    },
    portaId: porta.id,
  };
}

/**
 * Apaga uma porta e devolve a parede no lugar dela. Paredes alinhadas dos dois lados voltam a ser uma só.
 */
export function trocarPortaPorParede(mapa: Mapa, id: string): Mapa {
  const porta = mapa.portas.find((p) => p.id === id);
  if (!porta) return mapa;
  let m = apagar(mapa, 'porta', id);
  const vizinha = m.paredes.find(
    (w) =>
      mesmoPonto(w.a, porta.a) ||
      mesmoPonto(w.b, porta.a) ||
      mesmoPonto(w.a, porta.b) ||
      mesmoPonto(w.b, porta.b),
  );
  m = { ...m, paredes: [...m.paredes, novaParede(porta.a, porta.b, vizinha)] };
  for (const ponta of [porta.a, porta.b]) m = juntarNoPonto(m, ponta) ?? m;
  return m;
}

/** Pontos de uma parede ou porta, para destacar na tela. */
export function pontasDoElemento(mapa: Mapa, tipo: TipoElemento, id: string): XY[] {
  const el =
    tipo === 'parede'
      ? mapa.paredes.find((p) => p.id === id)
      : mapa.portas.find((p) => p.id === id);
  return el ? [xy(el.a), xy(el.b)] : [];
}
