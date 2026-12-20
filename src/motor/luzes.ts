/**
 * Luzes (etapa 3d): tochas, lampiões, velas, fogueiras e luz mágica que o mestre põe no mapa. Funções puras.
 *
 * A regra do que fica iluminado continua na camada de escuridão (`motor/camadas.ts`), que corta a luz nas
 * paredes e nas peças que bloqueiam. Aqui ficam o catálogo, a edição e a lista de fontes que a cena 3D
 * acende (com cor, altura e sombra).
 */
import { ALCANCE_TOCHA } from './cena';
import { novoId } from './mapa';
import type { Luz, Mapa, XY } from './tipos';

export interface ModeloDeLuz {
  id: string;
  nome: string;
  /** Alcance em quadrados (1 quadrado = 5 pés). */
  alcance: number;
  /** Altura da chama, em quadrados. */
  altura: number;
  cor: string;
}

/** Catálogo, na ordem em que aparece para o mestre. */
export const MODELOS_DE_LUZ: readonly ModeloDeLuz[] = [
  { id: 'tocha', nome: 'Tocha na parede', alcance: ALCANCE_TOCHA, altura: 1.5, cor: '#ffa450' },
  { id: 'lampiao', nome: 'Lampião', alcance: 6, altura: 1.2, cor: '#ffd08a' },
  { id: 'vela', nome: 'Vela', alcance: 2, altura: 0.8, cor: '#ffc27a' },
  { id: 'fogueira', nome: 'Fogueira ou braseiro', alcance: 6, altura: 0.6, cor: '#ff8a3c' },
  { id: 'magica', nome: 'Luz mágica', alcance: 8, altura: 2, cor: '#9cc6ff' },
];

export const MODELO_DE_LUZ_PADRAO = MODELOS_DE_LUZ[0]!;

export const modeloDeLuz = (id: string): ModeloDeLuz =>
  MODELOS_DE_LUZ.find((m) => m.id === id) ?? MODELO_DE_LUZ_PADRAO;

export const ALCANCE_MINIMO = 1;
export const ALCANCE_MAXIMO = 30;
export const ALTURA_MINIMA = 0.1;
export const ALTURA_MAXIMA = 4;

/** Cor das tochas das miniaturas. */
export const COR_DA_TOCHA = '#ffa450';

const limitar = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const corValida = (c: string): boolean => /^#[0-9a-f]{6}$/i.test(c);

export function novaLuz(modeloId: string, q: XY): Luz {
  const m = modeloDeLuz(modeloId);
  return {
    id: novoId(),
    x: q.x,
    y: q.y,
    altura: m.altura,
    alcance: m.alcance,
    cor: m.cor,
    acesa: true,
    andar: 0,
  };
}

export function adicionarLuz(mapa: Mapa, l: Luz): Mapa {
  return { ...mapa, luzes: [...mapa.luzes, l] };
}

/** Altera uma luz. Alcance e altura ficam entre os limites; uma cor inválida é ignorada. */
export function atualizarLuz(mapa: Mapa, id: string, mudanca: Partial<Luz>): Mapa {
  const m = { ...mudanca };
  if (m.alcance !== undefined) m.alcance = limitar(m.alcance, ALCANCE_MINIMO, ALCANCE_MAXIMO);
  if (m.altura !== undefined) m.altura = limitar(m.altura, ALTURA_MINIMA, ALTURA_MAXIMA);
  if (m.cor !== undefined && !corValida(m.cor)) delete m.cor;
  return { ...mapa, luzes: mapa.luzes.map((l) => (l.id === id ? { ...l, ...m, id } : l)) };
}

/** Põe na luz o alcance, a altura e a cor de um modelo do catálogo. */
export const aplicarModeloDeLuz = (mapa: Mapa, id: string, modeloId: string): Mapa => {
  const { alcance, altura, cor } = modeloDeLuz(modeloId);
  return atualizarLuz(mapa, id, { alcance, altura, cor });
};

export function alternarLuz(mapa: Mapa, id: string): Mapa {
  const l = mapa.luzes.find((q) => q.id === id);
  return l ? atualizarLuz(mapa, id, { acesa: !l.acesa }) : mapa;
}

export function apagarLuz(mapa: Mapa, id: string): Mapa {
  return { ...mapa, luzes: mapa.luzes.filter((l) => l.id !== id) };
}

/** Cópia da luz um quadrado à direita, com id novo. */
export function duplicarLuz(mapa: Mapa, id: string): { mapa: Mapa; luzId: string } | null {
  const l = mapa.luzes.find((q) => q.id === id);
  if (!l) return null;
  const copia: Luz = { ...l, id: novoId(), x: l.x + 1 };
  return { mapa: adicionarLuz(mapa, copia), luzId: copia.id };
}

/** A luz mais próxima do ponto, dentro do raio (em quadrados). */
export function luzEm(mapa: Mapa, q: XY, raio: number, andar = 0): Luz | null {
  let melhor: Luz | null = null;
  let menor = raio;
  for (const l of mapa.luzes) {
    if (l.andar !== andar) continue;
    const d = Math.hypot(l.x - q.x, l.y - q.y);
    if (d <= menor) {
      menor = d;
      melhor = l;
    }
  }
  return melhor;
}

/** Uma fonte acesa, como a cena 3D a desenha. */
export interface FonteDaCena {
  /** `t:<id>` para a tocha de uma miniatura, `l:<id>` para uma luz fixa. */
  chave: string;
  x: number;
  y: number;
  altura: number;
  alcance: number;
  cor: string;
}

/**
 * Fontes acesas do andar, na ordem de prioridade para a sombra: primeiro as tochas das miniaturas (que andam
 * com o grupo), depois as luzes fixas, das mais próximas do ponto de interesse para as mais distantes.
 */
export function fontesDaCena(mapa: Mapa, perto?: XY, andar = 0): FonteDaCena[] {
  const tochas = mapa.miniaturas
    .filter((t) => t.tocha && t.andar === andar)
    .map((t) => ({
      chave: `t:${t.id}`,
      x: t.x,
      y: t.y,
      // A chama fica acima da cabeça, para o próprio peão não fazer sombra em tudo.
      altura: 1.25 * Math.max(0.5, t.tamanho || 1),
      alcance: ALCANCE_TOCHA,
      cor: COR_DA_TOCHA,
    }));
  const dist = (l: XY): number => (perto ? Math.hypot(l.x - perto.x, l.y - perto.y) : 0);
  const fixas = mapa.luzes
    .filter((l) => l.acesa && l.andar === andar)
    .map((l) => ({
      chave: `l:${l.id}`,
      x: l.x,
      y: l.y,
      altura: l.altura,
      alcance: l.alcance,
      cor: l.cor,
    }))
    .sort((a, b) => dist(a) - dist(b));
  return [...tochas, ...fixas];
}
