/**
 * Miniaturas: criar, mover, alterar e apagar. Funções puras, como as de `edicao.ts`.
 */
import { novoId } from './mapa';
import type { Mapa, Miniatura, XY } from './tipos';

/** Cores dos peões, na ordem em que são distribuídas aos jogadores. */
export const CORES_DE_JOGADOR = ['#4da3ff', '#5cd67a', '#ffc94d', '#c17bff', '#ff8a4d', '#4de0d6'];
export const COR_DE_CRIATURA = '#d9473f';

export function novaMiniatura(mapa: Mapa, lado: Miniatura['lado'], p: XY): Miniatura {
  const mesmos = mapa.miniaturas.filter((t) => t.lado === lado);
  const n = mesmos.length + 1;
  const cor =
    lado === 'jogador'
      ? (CORES_DE_JOGADOR[(n - 1) % CORES_DE_JOGADOR.length] ?? '#4da3ff')
      : COR_DE_CRIATURA;
  return {
    id: novoId(),
    nome: lado === 'jogador' ? `Jogador ${n}` : `Criatura ${n}`,
    lado,
    tamanho: 1,
    x: p.x,
    y: p.y,
    tocha: false,
    infravisao: 0,
    sangueFrio: false,
    sempreVisivel: false,
    aparencia: { tipo: 'peao', cor },
    andar: 0,
  };
}

export function adicionarMiniatura(mapa: Mapa, t: Miniatura): Mapa {
  return { ...mapa, miniaturas: [...mapa.miniaturas, t] };
}

export function atualizarMiniatura(mapa: Mapa, id: string, mudanca: Partial<Miniatura>): Mapa {
  return {
    ...mapa,
    miniaturas: mapa.miniaturas.map((t) => (t.id === id ? { ...t, ...mudanca, id } : t)),
  };
}

export function apagarMiniatura(mapa: Mapa, id: string): Mapa {
  return { ...mapa, miniaturas: mapa.miniaturas.filter((t) => t.id !== id) };
}

/** Centro do quadrado do grid onde cai o ponto (para miniaturas de tamanho ímpar). */
export function centroDoQuadrado(p: XY, tamanho = 1): XY {
  // Tamanho par ocupa a junção de quadrados; ímpar, o centro de um.
  const desvio = tamanho % 2 === 0 ? 0 : 0.5;
  return { x: Math.round(p.x - desvio) + desvio, y: Math.round(p.y - desvio) + desvio };
}

/** A miniatura sob o ponto (a de cima, se houver mais de uma), dentro do seu raio mais uma folga. */
export function miniaturaEm(mapa: Mapa, p: XY, folga = 0): Miniatura | null {
  let melhor: Miniatura | null = null;
  let d = Infinity;
  for (const t of mapa.miniaturas) {
    const dt = Math.hypot(t.x - p.x, t.y - p.y);
    if (dt <= Math.max(0.3, t.tamanho * 0.45) + folga && dt <= d) {
      d = dt;
      melhor = t;
    }
  }
  return melhor;
}
