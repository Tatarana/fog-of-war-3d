/**
 * Criação do mapa e conversão entre pixels da imagem e quadrados do grid. Funções puras.
 */
import { VERSAO_FORMATO, type Alinhamento, type ImagemPiso, type Mapa, type Ponto } from './tipos';

/** Altura padrão das paredes, em quadrados (10 pés). */
export const ALTURA_PAREDE_PADRAO = 2;

/** Lado mínimo aceito para um quadrado, em pixels da imagem. Abaixo disso o alinhamento é um engano. */
export const PX_POR_QUADRADO_MINIMO = 4;

/**
 * Identificador aleatório, sem ordem nem contagem embutidas: a visão player não pode deduzir quantas peças
 * existem pelos números (docs/arquitetura.md §4).
 */
export function novoId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('');
}

/** Pixel da imagem → quadrados do grid. */
export function pxParaQuadrado(al: Alinhamento, px: number, py: number): Ponto {
  return [(px - al.origemX) / al.pxPorQuadrado, (py - al.origemY) / al.pxPorQuadrado];
}

/** Quadrados do grid → pixel da imagem. */
export function quadradoParaPx(al: Alinhamento, x: number, y: number): Ponto {
  return [al.origemX + x * al.pxPorQuadrado, al.origemY + y * al.pxPorQuadrado];
}

/** Retângulo, em quadrados, que a imagem do piso cobre. O canto (0, 0) do grid pode cair dentro dela. */
export function limitesDaImagem(piso: ImagemPiso): {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
} {
  const [x0, y0] = pxParaQuadrado(piso.alinhamento, 0, 0);
  const [x1, y1] = pxParaQuadrado(piso.alinhamento, piso.larguraPx, piso.alturaPx);
  return { x0, y0, x1, y1 };
}

/**
 * Alinhamento a partir de dois cantos opostos marcados na imagem, abrangendo `nx` × `ny` quadrados.
 * Marcar vários quadrados de uma vez dilui o erro do clique. A origem fica no canto de grid mais próximo do
 * topo esquerdo da imagem, para as coordenadas começarem perto de zero.
 */
export function alinhamentoPorCantos(a: Ponto, b: Ponto, nx = 1, ny = 1): Alinhamento | null {
  const ladoX = Math.abs(b[0] - a[0]) / nx;
  const ladoY = Math.abs(b[1] - a[1]) / ny;
  const lado = (ladoX + ladoY) / 2;
  if (!(lado >= PX_POR_QUADRADO_MINIMO)) return null;
  const resto = (v: number): number => ((v % lado) + lado) % lado;
  return {
    pxPorQuadrado: lado,
    origemX: resto(Math.min(a[0], b[0])),
    origemY: resto(Math.min(a[1], b[1])),
  };
}

/** Alinhamento inicial de uma imagem ainda não alinhada: 25 quadrados na largura, como no cloud. */
export function alinhamentoInicial(larguraPx: number): Alinhamento {
  return {
    pxPorQuadrado: Math.max(PX_POR_QUADRADO_MINIMO, larguraPx / 25),
    origemX: 0,
    origemY: 0,
  };
}

/** Tamanho do mapa em quadrados, arredondado para cima, a partir da imagem e do alinhamento. */
export function tamanhoPelaImagem(piso: ImagemPiso): { largura: number; altura: number } {
  const { x1, y1 } = limitesDaImagem(piso);
  return { largura: Math.max(1, Math.ceil(x1)), altura: Math.max(1, Math.ceil(y1)) };
}

/** Mapa vazio, com ou sem imagem de piso. */
export function criarMapa(nome: string, piso: ImagemPiso | null = null): Mapa {
  const tamanho = piso ? tamanhoPelaImagem(piso) : { largura: 20, altura: 20 };
  return {
    formato: VERSAO_FORMATO,
    id: novoId(),
    nome,
    ...tamanho,
    tema: 'masmorra',
    piso,
    paredes: [],
    portas: [],
    pecas: [],
    luzes: [],
    miniaturas: [],
    notas: [],
  };
}

/** Troca o alinhamento da imagem e recalcula o tamanho do mapa. Devolve um mapa novo. */
export function realinhar(mapa: Mapa, al: Alinhamento): Mapa {
  if (!mapa.piso) return mapa;
  const antigo = mapa.piso.alinhamento;
  const piso = { ...mapa.piso, alinhamento: al };
  // O que já foi traçado acompanha a imagem: o mesmo pixel continua sob cada ponta de parede.
  const converter = (x: number, y: number): Ponto => {
    const [px, py] = quadradoParaPx(antigo, x, y);
    return pxParaQuadrado(al, px, py);
  };
  const ponto = (p: Ponto): Ponto => converter(p[0], p[1]);
  const xy = <T extends { x: number; y: number }>(o: T): T => {
    const [x, y] = converter(o.x, o.y);
    return { ...o, x, y };
  };
  return {
    ...mapa,
    piso,
    ...tamanhoPelaImagem(piso),
    paredes: mapa.paredes.map((p) => ({ ...p, a: ponto(p.a), b: ponto(p.b) })),
    portas: mapa.portas.map((p) => ({ ...p, a: ponto(p.a), b: ponto(p.b) })),
    pecas: mapa.pecas.map(xy),
    luzes: mapa.luzes.map(xy),
    miniaturas: mapa.miniaturas.map(xy),
    notas: mapa.notas.map(xy),
  };
}
