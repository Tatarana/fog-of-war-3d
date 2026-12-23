/**
 * Formato do mapa (docs/arquitetura.md §3).
 *
 * Todas as coordenadas estão em QUADRADOS do grid (1 quadrado = 5 pés), não em pixels. A imagem do piso tem
 * um alinhamento próprio, que converte pixels da imagem em quadrados; trocar a imagem por outra de maior
 * resolução só muda esse alinhamento.
 *
 * Todo elemento tem `andar`, sempre 0 por enquanto, para o formato aguentar masmorras de vários andares.
 */

/** Versão do formato. Mudanças incompatíveis sobem o número e ganham conversão. */
export const VERSAO_FORMATO = 1;

/** Ponto em quadrados do grid: x para a direita, y para baixo (como na imagem). */
export type Ponto = readonly [x: number, y: number];

export interface XY {
  x: number;
  y: number;
}

/**
 * Como a imagem do piso se encaixa no grid. `pxPorQuadrado` é o lado de um quadrado em pixels da imagem;
 * (`origemX`, `origemY`) é o pixel da imagem onde fica o canto (0, 0) do grid.
 */
export interface Alinhamento {
  pxPorQuadrado: number;
  origemX: number;
  origemY: number;
}

/** Imagem do piso. `chave` identifica o arquivo (no armazenamento local ou no R2). */
export interface ImagemPiso {
  chave: string;
  /** Tamanho da imagem em pixels. */
  larguraPx: number;
  alturaPx: number;
  alinhamento: Alinhamento;
}

/** Segmento que bloqueia visão e luz. `oid` marca os segmentos que pertencem a um mesmo objeto. */
export interface Segmento {
  a: Ponto;
  b: Ponto;
  oid?: string;
}

/** Coluna (círculo) ou bloco (retângulo) que bloqueia visão e luz. */
export type Objeto =
  | { id: string; k: 'c'; x: number; y: number; r: number }
  | { id: string; k: 'r'; x1: number; y1: number; x2: number; y2: number };

export interface Parede {
  id: string;
  a: Ponto;
  b: Ponto;
  /** Altura em quadrados. */
  altura: number;
  material: string;
  andar: number;
  /**
   * Parede levantada sozinha pela borda do piso de um projeto de IA (etapa 6). Ela acompanha o piso quando o
   * agente muda as salas; a que o mestre mexe perde a marca e não é mais refeita.
   */
  auto?: boolean;
}

/** Grade e janela fecham a passagem, mas deixam ver através. */
export type TipoPorta = 'madeira' | 'ferro' | 'grade' | 'janela';

/** Porta ou janela sobre uma parede, de A a B. Porta aberta não bloqueia visão nem luz. */
export interface Porta {
  id: string;
  a: Ponto;
  b: Ponto;
  tipo: TipoPorta;
  aberta: boolean;
  trancada: boolean;
  /** Porta secreta: para os jogadores, é parede comum até o mestre revelar. */
  secreta: boolean;
  andar: number;
}

/** Poço aberto no chão: não tem parede em volta e deixa ver através, mas não se anda por ele. */
export type TipoPoco = 'lava' | 'agua' | 'abismo';
export const TIPOS_DE_POCO: readonly TipoPoco[] = ['lava', 'agua', 'abismo'];

/** Móvel ou objeto do catálogo do tema. */
export interface Peca {
  id: string;
  modelo: string;
  x: number;
  y: number;
  /** Giro em graus. */
  giro: number;
  escala: number;
  /** Medidas próprias da base, em quadrados, no lugar das do modelo (uma coluna ou um bloco importado). */
  largura?: number;
  profundidade?: number;
  bloqueiaVisao: boolean;
  andar: number;
}

export interface Luz {
  id: string;
  x: number;
  y: number;
  /** Altura em quadrados. */
  altura: number;
  /** Alcance em quadrados. */
  alcance: number;
  /** Cor em hexadecimal, como `#ffb060`. */
  cor: string;
  acesa: boolean;
  andar: number;
}

/** Como a miniatura aparece. A foto e o glTF próprios abrem espaço para a miniatura real fotografada. */
export type Aparencia =
  | { tipo: 'peao'; cor: string }
  | { tipo: 'modelo'; modelo: string }
  | { tipo: 'foto'; chave: string }
  | { tipo: 'gltf'; chave: string };

export interface Miniatura {
  id: string;
  nome: string;
  lado: 'jogador' | 'criatura';
  /** Tamanho em quadrados (1 = médio, 2 = grande). */
  tamanho: number;
  x: number;
  y: number;
  tocha: boolean;
  /** Alcance da infravisão em quadrados; 0 = não tem. */
  infravisao: number;
  /** Sangue frio: invisível à infravisão. */
  sangueFrio: boolean;
  /** Sempre visível aos jogadores, mesmo no escuro ou sob a névoa. */
  sempreVisivel: boolean;
  aparencia: Aparencia;
  andar: number;
}

export type TipoNota = 'sala' | 'armadilha' | 'tesouro' | 'segredo';

export interface Nota {
  id: string;
  tipo: TipoNota;
  x: number;
  y: number;
  titulo: string;
  texto: string;
  revelada: boolean;
  andar: number;
}

/** Comentário que o mestre deixa num ponto do mapa para o agente de IA (etapa 6). Só o mestre e o agente veem. */
export interface Comentario {
  id: string;
  x: number;
  y: number;
  texto: string;
  criadoEm: number;
  resolvido: boolean;
  /** Resposta do agente, quando ele trata o comentário. */
  resposta?: string;
}

/**
 * Projeto de IA (etapa 6): o mapa nasce de uma imagem 2D que o agente lê pelas ferramentas do Fog. A imagem
 * não vira o piso: é a planta que o agente segue e que o mestre pode ver por baixo para conferir.
 */
export interface ProjetoIA {
  /** Código curto que o mestre passa ao agente. */
  codigo: string;
  /** A imagem original e o grid confirmado pelo mestre. */
  referencia: ImagemPiso;
}

export interface Mapa {
  formato: typeof VERSAO_FORMATO;
  id: string;
  nome: string;
  /** Tamanho em quadrados. */
  largura: number;
  altura: number;
  tema: string;
  piso: ImagemPiso | null;
  /**
   * Mapa sem imagem (etapa 3a): quadrados que são chão, um bit por quadrado em base64 (ver
   * `piso-desenhado.ts`). Ausente nos mapas feitos de imagem.
   */
  pisoDesenhado?: string;
  /**
   * Células do piso desenhado por lado de quadrado. Ausente = 1. Os projetos de IA usam 2 (meio quadrado),
   * porque mapas reais costumam ter paredes nas meias linhas do grid; o grid do jogo continua o mesmo.
   */
  resolucaoPiso?: 2;
  /**
   * Poços do piso desenhado (lava, água, abismo), um mapa de bits por tipo, na mesma grade e codificação do
   * `pisoDesenhado`. A célula de poço também é piso (por isso não ganha parede em volta); só a aparência muda.
   */
  pocos?: Partial<Record<TipoPoco, string>>;
  paredes: Parede[];
  portas: Porta[];
  pecas: Peca[];
  luzes: Luz[];
  miniaturas: Miniatura[];
  notas: Nota[];
  /** Só nos projetos de IA. */
  projeto?: ProjetoIA;
  comentarios?: Comentario[];
}
