/**
 * Mapa 2D do fog-of-war (cloud ou v1) → mapa 3D. Funções puras.
 *
 * O fog-of-war guarda tudo em pixels da imagem; aqui tudo vira quadrados pelo alinhamento: o grid calibrado
 * no fog-of-war, ou o que a leitura achar na imagem quando não houver calibração.
 *
 * Correspondência:
 * - paredes e portas → paredes em pé e portas de madeira, no mesmo estado (aberta ou fechada);
 * - colunas e blocos → peças Coluna e Bloco de pedra, com as medidas de cada um, que bloqueiam a visão;
 * - luzes fixas → luzes, com o alcance em quadrados (pés ÷ 5);
 * - notas → notas, com o texto do mestre no fim;
 * - monstros e NPCs → miniaturas de criatura; os tokens dos jogadores → miniaturas de jogador.
 */
import type { EstadoFow, GridFow, NotaFow, PontoFow } from '../shared/arquivo-nevoa';
import { novaParede } from './edicao';
import { PX_POR_QUADRADO_MINIMO, criarMapa, novoId, pxParaQuadrado } from './mapa';
import { COR_DE_CRIATURA, CORES_DE_JOGADOR } from './miniaturas';
import { novaPeca } from './pecas';
import type {
  Alinhamento,
  ImagemPiso,
  Luz,
  Mapa,
  Miniatura,
  Nota,
  Parede,
  Peca,
  Ponto,
  Porta,
  TipoNota,
} from './tipos';

/** 1 quadrado = 5 pés. */
const PES_POR_QUADRADO = 5;
/** Lados do polígono que contorna uma coluna. */
const COR_DE_NPC = '#d9a03f';
const COR_DA_LUZ = '#ffb060';
const ALTURA_DA_LUZ = 1.5;

const TIPO_DA_NOTA: Record<NotaFow['kind'], TipoNota> = {
  room: 'sala',
  trap: 'armadilha',
  loot: 'tesouro',
  secret: 'segredo',
};

const TITULO_PADRAO: Record<TipoNota, string> = {
  sala: 'Sala',
  armadilha: 'Armadilha',
  tesouro: 'Tesouro',
  segredo: 'Segredo',
};

const numero = (v: unknown, padrao = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : padrao;

const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

const pontoValido = (p: unknown): p is PontoFow =>
  Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/** Alinhamento do grid calibrado no fog-of-war, ou `null` se o mapa não tem calibração. */
export function alinhamentoDoFow(grid: GridFow | null): Alinhamento | null {
  const px = numero(grid?.px);
  if (px < PX_POR_QUADRADO_MINIMO) return null;
  return { pxPorQuadrado: px, origemX: numero(grid?.ox), origemY: numero(grid?.oy) };
}

export interface MapaImportado {
  mapa: Mapa;
  /** Quantos elementos de cada tipo vieram, para o resumo. */
  contagem: {
    paredes: number;
    portas: number;
    objetos: number;
    luzes: number;
    notas: number;
    criaturas: number;
    jogadores: number;
  };
}

/**
 * Converte o estado de um mapa do fog-of-war. `piso` traz a imagem (tamanho em pixels, chave) e o
 * alinhamento que vale: o do fog-of-war (`alinhamentoDoFow`) ou outro, se ele não tiver calibração.
 */
/**
 * `fotos`: o hash da foto de cada jogador, na ordem dos slots do fog-of-war (já guardadas na campanha); sem
 * foto, o jogador vira peão.
 */
export function converterDoFow(
  estado: EstadoFow,
  nome: string,
  piso: ImagemPiso,
  fotos: readonly (string | null)[] = [],
): MapaImportado {
  const al = piso.alinhamento;
  const q = (x: number, y: number): Ponto => pxParaQuadrado(al, x, y);
  const xy = (o: { x: unknown; y: unknown }): { x: number; y: number } => {
    const [x, y] = q(numero(o.x), numero(o.y));
    return { x, y };
  };
  const pes = (ft: unknown): number => Math.max(0, numero(ft)) / PES_POR_QUADRADO;

  const paredes: Parede[] = [];
  const portas: Porta[] = [];
  for (const w of Array.isArray(estado.walls) ? estado.walls : []) {
    if (!w || !pontoValido(w.a) || !pontoValido(w.b)) continue;
    const a = q(w.a[0], w.a[1]);
    const b = q(w.b[0], w.b[1]);
    if (a[0] === b[0] && a[1] === b[1]) continue;
    if (w.door)
      portas.push({
        id: novoId(),
        a,
        b,
        tipo: 'madeira',
        aberta: !!w.open,
        trancada: false,
        secreta: false,
        andar: 0,
      });
    else paredes.push(novaParede(a, b));
  }

  // Colunas e blocos viram peças do catálogo, com as medidas de cada um, bloqueando a visão.
  const objetos = Array.isArray(estado.grid?.objs) ? estado.grid.objs : [];
  const lado = (px: number): number => px / al.pxPorQuadrado;
  const pecas: Peca[] = [];
  for (const o of objetos) {
    if (o?.k === 'c') {
      const r = numero(o.r);
      if (r <= 0) continue;
      const peca = novaPeca('coluna', xy(o));
      pecas.push({ ...peca, largura: lado(2 * r), profundidade: lado(2 * r), bloqueiaVisao: true });
    } else if (o?.k === 'r') {
      const x1 = Math.min(numero(o.x1), numero(o.x2));
      const x2 = Math.max(numero(o.x1), numero(o.x2));
      const y1 = Math.min(numero(o.y1), numero(o.y2));
      const y2 = Math.max(numero(o.y1), numero(o.y2));
      if (x2 <= x1 || y2 <= y1) continue;
      const peca = novaPeca('bloco', xy({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }));
      pecas.push({
        ...peca,
        largura: lado(x2 - x1),
        profundidade: lado(y2 - y1),
        bloqueiaVisao: true,
      });
    }
  }

  const luzes: Luz[] = (Array.isArray(estado.grid?.lights) ? estado.grid.lights : [])
    .filter((l) => l && numero(l.ft) > 0)
    .map((l) => ({
      id: novoId(),
      ...xy(l),
      altura: ALTURA_DA_LUZ,
      alcance: pes(l.ft),
      cor: COR_DA_LUZ,
      acesa: !!l.on,
      andar: 0,
    }));

  const notas: Nota[] = (Array.isArray(estado.grid?.pins) ? estado.grid.pins : [])
    .filter((p) => p && p.kind in TIPO_DA_NOTA)
    .map((p) => {
      const tipo = TIPO_DA_NOTA[p.kind];
      const partes = [texto(p.text).trim()];
      const doMestre = texto(p.notes).trim();
      if (doMestre) partes.push(`Notas do mestre: ${doMestre}`);
      return {
        id: novoId(),
        tipo,
        ...xy(p),
        titulo: texto(p.title).trim() || texto(p.n).trim() || TITULO_PADRAO[tipo],
        texto: partes.filter(Boolean).join('\n\n'),
        revelada: !!p.shown,
        andar: 0,
      };
    });

  const criaturas: Miniatura[] = (Array.isArray(estado.crit) ? estado.crit : [])
    .filter((c) => c && typeof c === 'object')
    .map((c, i) => ({
      id: novoId(),
      nome: texto(c.name).trim() || `Criatura ${i + 1}`,
      lado: 'criatura',
      tamanho: Math.min(6, Math.max(0.5, numero(c.scale, 1))),
      ...xy(c),
      tocha: !!c.torch,
      infravisao: 0,
      sangueFrio: !!c.cold,
      sempreVisivel: !!c.show,
      aparencia: { tipo: 'peao', cor: c.kind === 'npc' ? COR_DE_NPC : COR_DE_CRIATURA },
      andar: 0,
    }));

  const jogadores: Miniatura[] = [];
  (Array.isArray(estado.tokPos) ? estado.tokPos : []).forEach((t, i) => {
    if (!t || typeof t !== 'object') return;
    jogadores.push({
      id: novoId(),
      nome: `Jogador ${i + 1}`,
      lado: 'jogador',
      tamanho: 1,
      ...xy(t),
      tocha: !!t.torch,
      infravisao: pes(t.infra),
      sangueFrio: false,
      sempreVisivel: false,
      aparencia: fotos[i]
        ? { tipo: 'foto', chave: fotos[i] }
        : { tipo: 'peao', cor: CORES_DE_JOGADOR[i % CORES_DE_JOGADOR.length]! },
      andar: 0,
    });
  });

  const mapa: Mapa = {
    ...criarMapa(nome, piso),
    paredes,
    portas,
    pecas,
    luzes,
    notas,
    miniaturas: [...jogadores, ...criaturas],
  };
  return {
    mapa,
    contagem: {
      paredes: paredes.length,
      portas: portas.length,
      objetos: pecas.length,
      luzes: luzes.length,
      notas: notas.length,
      criaturas: criaturas.length,
      jogadores: jogadores.length,
    },
  };
}
