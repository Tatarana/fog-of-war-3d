/**
 * Masmorra de exemplo: salas, corredores, portas e miniaturas prontos, para testar sem desenhar nada. É
 * fictícia e não vem de nenhuma campanha. A imagem que a acompanha é desenhada em `src/dm/exemplo.ts`, com
 * os mesmos dados.
 */
import {
  adicionarParedes,
  apagar,
  dividirParede,
  inserirPorta,
  segmentosDoRetangulo,
} from './edicao';
import { distanciaAoSegmento } from './geometria';
import { adicionarLuz, novaLuz } from './luzes';
import { realinhar } from './mapa';
import { adicionarMiniatura, novaMiniatura } from './miniaturas';
import { adicionarPeca, novaPeca } from './pecas';
import type { Mapa, Miniatura, XY } from './tipos';

/** Grid pintado na imagem: 48 px por quadrado, começando deslocado. */
export const EXEMPLO_ALINHAMENTO = { pxPorQuadrado: 48, origemX: 21, origemY: 14 } as const;

/** Salas e corredores, em quadrados: x, y, largura, altura. */
export const EXEMPLO_AREAS: readonly (readonly [x: number, y: number, w: number, h: number])[] = [
  [2, 2, 8, 6],
  [10, 4, 6, 2],
  [16, 1, 9, 9],
  [5, 8, 2, 5],
  [2, 13, 10, 7],
  [12, 15, 7, 2],
  [19, 12, 7, 9],
  [20, 10, 2, 2],
];

/** Centro de cada porta, em quadrados, e se ela fica numa parede vertical. */
export const EXEMPLO_PORTAS: readonly (readonly [x: number, y: number, vertical: boolean])[] = [
  [10, 4.5, true],
  [16, 4.5, true],
  [5.5, 8, false],
  [5.5, 13, false],
  [12, 15.5, true],
  [19, 15.5, true],
  [20.5, 10, false],
  [20.5, 12, false],
];

const MINIATURAS: readonly (readonly [
  Miniatura['lado'],
  string,
  number,
  number,
  Partial<Miniatura>,
])[] = [
  ['jogador', 'Aria', 4.5, 4.5, { tocha: true }],
  ['jogador', 'Brom', 5.5, 5.5, { infravisao: 12 }],
  ['jogador', 'Lia', 3.5, 6.5, {}],
  ['criatura', 'Goblin', 21.5, 5.5, {}],
  ['criatura', 'Ogro', 22.5, 16.5, { tamanho: 2 }],
  ['criatura', 'Esqueleto', 6.5, 16.5, { sangueFrio: true }],
];

/** Móveis da masmorra: modelo, centro (em quadrados) e giro. */
const PECAS: readonly (readonly [modelo: string, x: number, y: number, giro: number])[] = [
  ['mesa', 8, 3.5, 90],
  ['cadeira', 7.25, 3.5, 270],
  ['bau', 2.5, 2.5, 0],
  ['mesa', 20.5, 3, 0],
  ['cadeira', 20, 3.75, 180],
  ['cadeira', 21, 3.75, 180],
  ['barril', 24.5, 1.5, 0],
  ['barril', 24.5, 2.5, 0],
  ['caixote', 23.5, 1.5, 0],
  ['estante', 18, 9.25, 180],
  ['sarcofago', 9.5, 16.5, 0],
  ['coluna', 4, 15, 0],
  ['coluna', 4, 18, 0],
  ['braseiro', 25.5, 12.5, 0],
  ['bau', 25.5, 20.5, 0],
  ['entulho', 20, 19.5, 0],
];

/** Luzes fixas: modelo, ponto (em quadrados) e altura própria, se houver. */
const LUZES: readonly (readonly [modelo: string, x: number, y: number, altura?: number])[] = [
  ['tocha', 16.35, 2.5],
  ['tocha', 24.65, 8.5],
  ['tocha', 2.35, 16.5],
  ['magica', 9.5, 14.5],
  ['fogueira', 25.5, 12.5, 0.95],
];

function paredesNoPonto(m: Mapa, p: XY): Mapa['paredes'] {
  return m.paredes.filter((w) => distanciaAoSegmento(p, w.a, w.b) < 1e-6);
}

/**
 * Monta a masmorra sobre um mapa recém-criado com a imagem de exemplo: alinha o grid, levanta as paredes,
 * abre as portas e põe os móveis, as luzes e as miniaturas.
 */
export function montarMasmorraDeExemplo(mapa: Mapa): Mapa {
  let m = realinhar(mapa, EXEMPLO_ALINHAMENTO);
  for (const [x, y, w, h] of EXEMPLO_AREAS)
    m = adicionarParedes(m, segmentosDoRetangulo([x, y], [x + w, y + h]));

  for (const [x, y] of EXEMPLO_PORTAS) {
    const p = { x, y };
    const parede = paredesNoPonto(m, p)[0];
    if (!parede) continue;
    const r = inserirPorta(m, parede.id, p);
    if (!r) continue;
    m = r.mapa;
    const porta = m.portas.find((d) => d.id === r.portaId);
    if (!porta) continue;
    // Onde a borda da sala e a do corredor se sobrepõem, a segunda parede também abre o vão.
    for (let i = 0; i < 4; i++) {
      const w = paredesNoPonto(m, p)[0];
      if (!w) break;
      m = dividirParede(m, w.id, { x: porta.a[0], y: porta.a[1] });
      const w2 = paredesNoPonto(m, p)[0];
      if (w2) m = dividirParede(m, w2.id, { x: porta.b[0], y: porta.b[1] });
      const w3 = paredesNoPonto(m, p)[0];
      if (w3) m = apagar(m, 'parede', w3.id);
    }
  }

  for (const [modelo, x, y, giro] of PECAS) m = adicionarPeca(m, novaPeca(modelo, { x, y }, giro));
  for (const [modelo, x, y, altura] of LUZES) {
    const l = novaLuz(modelo, { x, y });
    m = adicionarLuz(m, altura === undefined ? l : { ...l, altura });
  }

  for (const [lado, nome, x, y, extra] of MINIATURAS)
    m = adicionarMiniatura(m, { ...novaMiniatura(m, lado, { x, y }), nome, ...extra });
  return m;
}
