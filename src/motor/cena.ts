/**
 * Regras da cena: luz, alcance da visão, infravisão e criaturas escondidas. Funções puras.
 * Portadas do `fog-of-war-cloud` (`motor/cena.ts`), com duas mudanças: tudo em quadrados do grid e o mapa
 * no formato novo. As regras das notas (avisos de armadilha e sala) entram junto com as notas.
 *
 * As regras que dependem da névoa e da escuridão já compostas recebem um `Amostrador`, que devolve o alfa
 * (0–255) da camada no ponto. Quem tem as camadas (o navegador do mestre) fornece a implementação.
 */
import { linhaBloqueada } from './geometria';
import type { Mapa, Miniatura, Segmento, XY } from './tipos';
import { bloqueadoresDoMapa } from './visao';

/** Ajustes de visão do mestre (não são salvos por mapa). */
export interface OpcoesVisao {
  /** Alcance da visão sem nenhuma luz acesa, em quadrados. */
  alcanceSemLuz: number;
  /** As miniaturas de jogador revelam o que veem enquanto andam. */
  revelarAoMover: boolean;
  /** "Lembrar áreas já vistas": a memória fica aberta (só escurecida) depois que a miniatura sai. */
  lembrarVisto: boolean;
}

export const OPCOES_PADRAO: OpcoesVisao = {
  alcanceSemLuz: 12,
  revelarAoMover: true,
  lembrarVisto: true,
};

/** Alcance da tocha: 40 pés = 8 quadrados, como no cloud. */
export const ALCANCE_TOCHA = 8;

/** Alfa (0–255) de uma camada no ponto do mapa: 255 = coberto/escuro, 0 = aberto/iluminado. */
export type Amostrador = (x: number, y: number) => number;

export interface Amostras {
  /** Cobertura final dos jogadores (névoa do mestre − visão atual − memória). */
  cobertura: Amostrador;
  /** Camada de escuridão (só consultada quando há luz acesa). */
  escuridao: Amostrador;
}

/** Limiares do cloud para "coberto pela névoa" e "no escuro". */
export const LIMIAR_NEVOA = 128;
export const LIMIAR_ESCURO = 200;

export interface FonteDeLuz extends XY {
  R: number;
}

export const jogadores = (m: Mapa): Miniatura[] => m.miniaturas.filter((t) => t.lado === 'jogador');
export const criaturas = (m: Mapa): Miniatura[] =>
  m.miniaturas.filter((t) => t.lado === 'criatura');

/** Raio da miniatura no chão, em quadrados. */
export const raioDaMiniatura = (t: Miniatura): number => Math.max(0.15, (t.tamanho || 1) * 0.4);

/** Tochas das miniaturas e luzes fixas acesas. */
export function fontesDeLuz(m: Mapa): FonteDeLuz[] {
  const tochas = m.miniaturas
    .filter((t) => t.tocha)
    .map((t) => ({ x: t.x, y: t.y, R: ALCANCE_TOCHA }));
  const fixas = m.luzes.filter((l) => l.acesa).map((l) => ({ x: l.x, y: l.y, R: l.alcance }));
  return [...tochas, ...fixas];
}

/** Com alguma luz acesa, os jogadores só enxergam o que está iluminado. */
export const escuridaoAtiva = (m: Mapa): boolean => fontesDeLuz(m).length > 0;

/** Alcance da linha de visão: com luz acesa, a visão vai longe e quem decide o que se vê é a luz. */
export const alcanceDaLinhaDeVisao = (m: Mapa, op: OpcoesVisao): number =>
  escuridaoAtiva(m) ? Math.max(op.alcanceSemLuz, ALCANCE_TOCHA * 3) : op.alcanceSemLuz;

/** Algum jogador com infravisão enxerga esta criatura de sangue quente no escuro? */
export function infravisaoVe(
  m: Mapa,
  t: Miniatura,
  a: Amostras,
  segs: readonly Segmento[] = bloqueadoresDoMapa(m),
): boolean {
  if (t.sangueFrio || !escuridaoAtiva(m)) return false;
  if (a.escuridao(t.x, t.y) <= LIMIAR_ESCURO) return false; // já iluminada: o desenho normal cuida dela
  if (a.cobertura(t.x, t.y) > LIMIAR_NEVOA) return false; // fora da área aberta
  return jogadores(m).some(
    (k) =>
      k.infravisao > 0 &&
      Math.hypot(k.x - t.x, k.y - t.y) <= k.infravisao &&
      !linhaBloqueada(k.x, k.y, t.x, t.y, segs),
  );
}

/** A criatura está escondida dos jogadores (sob a névoa, ou no escuro sem infravisão)? */
export function escondidaDosJogadores(m: Mapa, t: Miniatura, a: Amostras): boolean {
  if (t.lado === 'jogador' || t.sempreVisivel) return false;
  if (a.cobertura(t.x, t.y) > LIMIAR_NEVOA) return true;
  return escuridaoAtiva(m) && a.escuridao(t.x, t.y) > LIMIAR_ESCURO && !infravisaoVe(m, t, a);
}

/** A névoa e a escuridão deixam os jogadores verem este ponto? */
export function pontoVisivel(m: Mapa, p: XY, a: Amostras): boolean {
  if (a.cobertura(p.x, p.y) > LIMIAR_NEVOA) return false;
  return !(escuridaoAtiva(m) && a.escuridao(p.x, p.y) > LIMIAR_ESCURO);
}

/**
 * Pontos intermediários do trajeto (sem as pontas) de onde a miniatura "olha" enquanto anda, para a
 * memória guardar o caminho. Passo = alcance/4, com mínimo de 0,08 quadrado (4 px num grid de 50, no cloud).
 */
export function pontosDoTrajeto(m: Mapa, op: OpcoesVisao, de: XY, para: XY): XY[] {
  const R = alcanceDaLinhaDeVisao(m, op);
  const dx = para.x - de.x;
  const dy = para.y - de.y;
  const d = Math.hypot(dx, dy);
  const passo = Math.max(0.08, R / 4);
  const pontos: XY[] = [];
  for (let q = passo; q < d; q += passo)
    pontos.push({ x: de.x + (dx * q) / d, y: de.y + (dy * q) / d });
  return pontos;
}
