/**
 * Projeto de IA (etapa 6): o agente monta o mapa por operações sobre a planta, sempre em linhas do grid (ou nas
 * meias linhas, quando o piso tem resolução 2).
 *
 * - O piso é o mapa de bits do piso desenhado (etapa 3a): uma célula é chão ou vazio. A célula é o quadrado ou,
 *   na resolução 2, meio quadrado. Por dentro, tudo roda "em células" (coordenadas multiplicadas pela
 *   resolução), para as arestas serem sempre inteiras; as mensagens e o mapa guardado usam quadrados.
 * - As paredes da borda do piso são levantadas sozinhas e marcadas como automáticas. Quando o agente muda o
 *   piso, só as paredes automáticas em volta dos quadrados mudados são refeitas; as outras (finas, do mestre,
 *   fora da área mexida) ficam como estão, para o agente não desfazer o que o mestre corrigiu.
 * - Portas abrem o vão nas paredes que passam por elas.
 * - Poços (lava, água, abismo) são piso com outra aparência: sem parede em volta. Colunas (e estátuas, que o
 *   Fog representa como colunas) são peças Coluna, cilíndricas, que bloqueiam a visão.
 *
 * Funções puras; o Worker as usa nas ferramentas do MCP.
 */
import { apagar, novaParede, trocarPortaPorParede } from './edicao';
import { distanciaAoSegmento } from './geometria';
import { criarMapa, limitesDaImagem, novoId } from './mapa';
import { adicionarPeca, apagarPeca, medidasDaPeca, novaPeca } from './pecas';
import {
  comPisoDesenhado,
  comPoco,
  contarPiso,
  contarPocos,
  lerPisoDesenhado,
  lerPoco,
  pocosPorCelula,
  resolucaoDoPiso,
} from './piso-desenhado';
import {
  TIPOS_DE_POCO,
  type Comentario,
  type ImagemPiso,
  type Mapa,
  type Parede,
  type Peca,
  type Ponto,
  type Porta,
  type TipoPoco,
  type TipoPorta,
} from './tipos';

/**
 * Sobra na borda da imagem menor que isto (em quadrados) não vira uma fileira a mais: é o erro de medida do grid
 * (uma imagem de 22 quadrados exatos medida com o grid 0,02 px torto daria 23).
 */
export const SOBRA_IGNORADA = 0.25;

/** Tamanho do mapa de um projeto de IA, em quadrados inteiros, pela imagem e pelo grid confirmado. */
export function tamanhoDoProjeto(ref: ImagemPiso): { largura: number; altura: number } {
  const { x1, y1 } = limitesDaImagem(ref);
  return {
    largura: Math.max(1, Math.ceil(x1 - SOBRA_IGNORADA)),
    altura: Math.max(1, Math.ceil(y1 - SOBRA_IGNORADA)),
  };
}

/** Mapa novo de um projeto de IA: piso vazio, com a imagem original como referência. */
export function mapaDeProjeto(nome: string, referencia: ImagemPiso): Mapa {
  return {
    ...criarMapa(nome),
    ...tamanhoDoProjeto(referencia),
    pisoDesenhado: '',
    resolucaoPiso: 2,
    projeto: { codigo: '', referencia },
    comentarios: [],
  };
}

/** Ninguém montou nada ainda: trocar o grid não perde trabalho. */
export function plantaVazia(m: Mapa): boolean {
  return (
    contarPiso(m) === 0 &&
    [m.paredes, m.portas, m.pecas, m.luzes, m.miniaturas, m.notas, m.comentarios ?? []].every(
      (l) => l.length === 0,
    )
  );
}

export type TipoPortaDoAgente = TipoPorta | 'secreta';
export const TIPOS_DE_PORTA_DO_AGENTE: readonly TipoPortaDoAgente[] = [
  'madeira',
  'ferro',
  'grade',
  'janela',
  'secreta',
];

export type OperacaoPlanta =
  | { op: 'piso'; de: Ponto; ate: Ponto }
  | { op: 'vazio'; de: Ponto; ate: Ponto }
  | { op: 'parede'; de: Ponto; ate: Ponto }
  | { op: 'abrir'; de: Ponto; ate: Ponto }
  | { op: 'porta'; de: Ponto; ate: Ponto; tipo?: TipoPortaDoAgente }
  | { op: 'poco'; de: Ponto; ate: Ponto; tipo?: TipoPoco }
  | { op: 'coluna'; em: Ponto; diametro?: number }
  | { op: 'apagar'; id: string }
  | {
      op: 'mudar_porta';
      id: string;
      tipo?: TipoPortaDoAgente;
      aberta?: boolean;
      trancada?: boolean;
    }
  | { op: 'responder_comentario'; id: string; resposta: string; resolvido?: boolean };

export interface ResultadoOperacoes {
  mapa: Mapa;
  /** Uma linha por operação aplicada. */
  feitas: string[];
}

export class ErroDePlanta extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroDePlanta';
  }
}

// ---------- Células ----------

const escalar = (p: Ponto, f: number): Ponto => [p[0] * f, p[1] * f];

/** O mapa "em células": largura, altura, paredes e portas multiplicadas pela resolução. */
function emCelulas(m: Mapa, r: number): Mapa {
  const c: Mapa = {
    ...m,
    largura: m.largura * r,
    altura: m.altura * r,
    paredes: m.paredes.map((w) => ({ ...w, a: escalar(w.a, r), b: escalar(w.b, r) })),
    portas: m.portas.map((p) => ({ ...p, a: escalar(p.a, r), b: escalar(p.b, r) })),
  };
  delete c.resolucaoPiso;
  return c;
}

/** Volta de células para quadrados, sobre o mapa original (o resto do mapa não passa pelas operações). */
function deCelulas(c: Mapa, original: Mapa, r: number): Mapa {
  const m: Mapa = {
    ...original,
    paredes: c.paredes.map((w) => ({ ...w, a: escalar(w.a, 1 / r), b: escalar(w.b, 1 / r) })),
    portas: c.portas.map((p) => ({ ...p, a: escalar(p.a, 1 / r), b: escalar(p.b, 1 / r) })),
  };
  if (c.pisoDesenhado !== undefined) m.pisoDesenhado = c.pisoDesenhado;
  if (c.pocos) m.pocos = c.pocos;
  else delete m.pocos;
  m.pecas = c.pecas;
  if (c.comentarios) m.comentarios = c.comentarios;
  return m;
}

/** Ponto em células escrito em quadrados, para as mensagens. */
const emQuadrados = (p: Ponto, r: number): string => `[${p[0] / r}, ${p[1] / r}]`;

// ---------- Arestas do grid ----------

/**
 * Aresta unitária do grid: `h` liga (x, y) a (x+1, y); `v` liga (x, y) a (x, y+1). Chave em texto, para
 * conjuntos.
 */
const arestaH = (x: number, y: number): string => `h${x},${y}`;
const arestaV = (x: number, y: number): string => `v${x},${y}`;

function lerAresta(k: string): { h: boolean; x: number; y: number } {
  const [x, y] = k.slice(1).split(',').map(Number) as [number, number];
  return { h: k[0] === 'h', x, y };
}

const meioDaAresta = (k: string): { x: number; y: number } => {
  const { h, x, y } = lerAresta(k);
  return h ? { x: x + 0.5, y } : { x, y: y + 0.5 };
};

const inteiro = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-6;

/** Arestas unitárias de um segmento reto no grid (horizontal ou vertical, pontas inteiras). */
function arestasDoSegmento(a: Ponto, b: Ponto): string[] | null {
  if (![a[0], a[1], b[0], b[1]].every(inteiro)) return null;
  const [ax, ay, bx, by] = [a[0], a[1], b[0], b[1]].map(Math.round) as [
    number,
    number,
    number,
    number,
  ];
  const r: string[] = [];
  if (ay === by && ax !== bx)
    for (let x = Math.min(ax, bx); x < Math.max(ax, bx); x++) r.push(arestaH(x, ay));
  else if (ax === bx && ay !== by)
    for (let y = Math.min(ay, by); y < Math.max(ay, by); y++) r.push(arestaV(ax, y));
  else return null;
  return r;
}

/** Junta arestas vizinhas na mesma linha em segmentos o mais longos possível. */
function juntarArestas(arestas: Iterable<string>): [Ponto, Ponto][] {
  const linhas = new Map<string, number[]>();
  for (const k of arestas) {
    const { h, x, y } = lerAresta(k);
    const chave = h ? `h${y}` : `v${x}`;
    const lista = linhas.get(chave) ?? [];
    lista.push(h ? x : y);
    linhas.set(chave, lista);
  }
  const r: [Ponto, Ponto][] = [];
  for (const [chave, posicoes] of linhas) {
    const h = chave[0] === 'h';
    const fixo = Number(chave.slice(1));
    posicoes.sort((p, q) => p - q);
    let inicio = posicoes[0]!;
    let fim = inicio + 1;
    const emitir = (): void => {
      r.push(
        h
          ? [
              [inicio, fixo],
              [fim, fixo],
            ]
          : [
              [fixo, inicio],
              [fixo, fim],
            ],
      );
    };
    for (const p of posicoes.slice(1)) {
      if (p === fim) fim++;
      else if (p >= fim) {
        emitir();
        inicio = p;
        fim = p + 1;
      }
    }
    emitir();
  }
  return r;
}

/** A parede automática, se for reta no grid, vira arestas; as outras não são tocadas. */
const arestasDaParedeAuto = (w: Parede): string[] | null =>
  w.auto ? arestasDoSegmento(w.a, w.b) : null;

function cobertaPor(
  meio: { x: number; y: number },
  lista: readonly { a: Ponto; b: Ponto }[],
): boolean {
  return lista.some((s) => distanciaAoSegmento(meio, s.a, s.b) < 1e-6);
}

// ---------- Piso ----------

function ehPiso(m: Mapa, bits: Uint8Array, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < m.largura && y < m.altura && bits[y * m.largura + x] === 1;
}

/** A aresta separa piso de vazio (a borda do mapa conta como vazio). */
function ehBorda(m: Mapa, bits: Uint8Array, k: string): boolean {
  const { h, x, y } = lerAresta(k);
  const [p, q] = h
    ? [ehPiso(m, bits, x, y - 1), ehPiso(m, bits, x, y)]
    : [ehPiso(m, bits, x - 1, y), ehPiso(m, bits, x, y)];
  return p !== q;
}

/**
 * Refaz as paredes automáticas em volta dos quadrados mudados: some a parede que não está mais na borda do
 * piso e aparece a que falta, menos onde já houver porta ou outra parede.
 */
function refazerBorda(m: Mapa, mudados: readonly [number, number][]): Mapa {
  if (!mudados.length) return m;
  const bits = lerPisoDesenhado(m);
  const zona = new Set<string>();
  for (const [x, y] of mudados) {
    zona.add(arestaH(x, y));
    zona.add(arestaH(x, y + 1));
    zona.add(arestaV(x, y));
    zona.add(arestaV(x + 1, y));
  }
  const afetadas: Parede[] = [];
  const ficam: Parede[] = [];
  const restantes = new Set<string>();
  for (const w of m.paredes) {
    const ar = arestasDaParedeAuto(w);
    if (ar && ar.some((k) => zona.has(k))) {
      afetadas.push(w);
      for (const k of ar) restantes.add(k);
    } else ficam.push(w);
  }
  for (const k of zona) if (!ehBorda(m, bits, k)) restantes.delete(k);
  for (const k of zona) {
    if (restantes.has(k) || !ehBorda(m, bits, k)) continue;
    const meio = meioDaAresta(k);
    if (cobertaPor(meio, m.portas) || cobertaPor(meio, ficam)) continue;
    restantes.add(k);
  }
  const modelo = afetadas[0];
  const novas = juntarArestas(restantes).map(([a, b]) =>
    novaParede(a, b, {
      ...(modelo ? { altura: modelo.altura, material: modelo.material } : {}),
      auto: true,
    }),
  );
  return { ...m, paredes: [...ficam, ...novas] };
}

function pintar(m: Mapa, de: Ponto, ate: Ponto, piso: boolean): Mapa {
  const bits = lerPisoDesenhado(m);
  const x0 = Math.min(de[0], ate[0]);
  const x1 = Math.max(de[0], ate[0]);
  const y0 = Math.min(de[1], ate[1]);
  const y1 = Math.max(de[1], ate[1]);
  const mudados: [number, number][] = [];
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = y * m.largura + x;
      if ((bits[i] === 1) !== piso) {
        bits[i] = piso ? 1 : 0;
        mudados.push([x, y]);
      }
    }
  return refazerBorda(comPisoDesenhado(m, bits), mudados);
}

/** Marca (ou, com `tipo` nulo, tira) poço nas células do retângulo; um tipo de poço tira os outros dali. */
function marcarPoco(m: Mapa, de: Ponto, ate: Ponto, tipo: TipoPoco | null): Mapa {
  const x0 = Math.min(de[0], ate[0]);
  const x1 = Math.max(de[0], ate[0]);
  const y0 = Math.min(de[1], ate[1]);
  const y1 = Math.max(de[1], ate[1]);
  let r = m;
  for (const t of TIPOS_DE_POCO) {
    if (t !== tipo && !r.pocos?.[t]) continue;
    const bits = lerPoco(r, t);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) bits[y * r.largura + x] = t === tipo ? 1 : 0;
    r = comPoco(r, t, bits);
  }
  return r;
}

/** Diâmetro padrão de uma coluna, em quadrados, e os limites aceitos. */
export const DIAMETRO_DA_COLUNA = 0.8;
const DIAMETRO_MINIMO = 0.3;
const DIAMETRO_MAXIMO = 3;

// ---------- Paredes e portas ----------

/** Tira de todas as paredes o trecho que passa por cima do segmento (reto no grid). */
function abrirVao(m: Mapa, a: Ponto, b: Ponto): Mapa {
  const alvo = new Set(arestasDoSegmento(a, b) ?? []);
  const paredes: Parede[] = [];
  for (const w of m.paredes) {
    const ar = arestasDoSegmento(w.a, w.b);
    if (ar && ar.some((k) => alvo.has(k))) {
      const sobra = ar.filter((k) => !alvo.has(k));
      for (const [p, q] of juntarArestas(sobra)) paredes.push(novaParede(p, q, w));
      continue;
    }
    // Parede fora do grid (traçada pelo mestre): só sai se estiver inteira dentro do vão.
    const dentro = [w.a, w.b].every((p) => distanciaAoSegmento({ x: p[0], y: p[1] }, a, b) < 1e-6);
    if (!dentro) paredes.push(w);
  }
  return { ...m, paredes };
}

function adicionarParedeFina(m: Mapa, a: Ponto, b: Ponto): Mapa {
  const livres = (arestasDoSegmento(a, b) ?? []).filter((k) => {
    const meio = meioDaAresta(k);
    return !cobertaPor(meio, m.paredes) && !cobertaPor(meio, m.portas);
  });
  const novas = juntarArestas(livres).map(([p, q]) => novaParede(p, q));
  return { ...m, paredes: [...m.paredes, ...novas] };
}

const dadosDoTipo = (t: TipoPortaDoAgente): { tipo: TipoPorta; secreta: boolean } =>
  t === 'secreta' ? { tipo: 'madeira', secreta: true } : { tipo: t, secreta: false };

function adicionarPorta(m: Mapa, a: Ponto, b: Ponto, tipo: TipoPortaDoAgente): Mapa {
  const sem = abrirVao(m, a, b);
  // Uma porta por trecho: a que já estiver em cima sai.
  const alvo = new Set(arestasDoSegmento(a, b) ?? []);
  const portas = sem.portas.filter((p) => {
    const ar = arestasDoSegmento(p.a, p.b);
    return !(ar && ar.some((k) => alvo.has(k)));
  });
  const porta: Porta = {
    id: novoId(),
    a,
    b,
    ...dadosDoTipo(tipo),
    aberta: false,
    trancada: false,
    andar: 0,
  };
  return { ...sem, portas: [...portas, porta] };
}

// ---------- Validação das operações ----------

/** Lê um ponto em quadrados e devolve em células (`m` já está em células). */
function exigirPonto(v: unknown, nome: string, m: Mapa, r: number): Ponto {
  if (
    !Array.isArray(v) ||
    v.length !== 2 ||
    !v.every((n) => typeof n === 'number' && Number.isFinite(n))
  )
    throw new ErroDePlanta(`“${nome}” precisa ser [x, y].`);
  const [x, y] = v as [number, number];
  if (!inteiro(x * r) || !inteiro(y * r))
    throw new ErroDePlanta(
      r === 2
        ? `“${nome}” = [${x}, ${y}]: use linhas do grid (inteiros) ou meias linhas (terminadas em ,5), não outro ponto no meio de um quadrado.`
        : `“${nome}” = [${x}, ${y}]: use linhas do grid (números inteiros), não o meio de um quadrado.`,
    );
  const p: Ponto = [Math.round(x * r), Math.round(y * r)];
  if (p[0] < 0 || p[1] < 0 || p[0] > m.largura || p[1] > m.altura)
    throw new ErroDePlanta(
      `“${nome}” = [${x}, ${y}] fica fora do mapa (0 a ${m.largura / r} em x, 0 a ${m.altura / r} em y).`,
    );
  return p;
}

function exigirReto(a: Ponto, b: Ponto, oque: string, r: number): void {
  if (!arestasDoSegmento(a, b))
    throw new ErroDePlanta(
      `${oque} de ${emQuadrados(a, r)} a ${emQuadrados(b, r)}: precisa ser horizontal ou vertical, sobre uma linha do grid, com comprimento de pelo menos ${r === 2 ? 'meio quadrado' : '1'}.`,
    );
}

function exigirRetangulo(a: Ponto, b: Ponto, r: number): void {
  if (a[0] === b[0] || a[1] === b[1])
    throw new ErroDePlanta(
      `Retângulo de ${emQuadrados(a, r)} a ${emQuadrados(b, r)} não tem área: “de” e “ate” são cantos opostos (linhas do grid).`,
    );
}

const comprimento = (a: Ponto, b: Ponto): number => Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);

function exigirTipo(v: unknown): TipoPortaDoAgente {
  if (v === undefined) return 'madeira';
  if (typeof v === 'string' && (TIPOS_DE_PORTA_DO_AGENTE as readonly string[]).includes(v))
    return v as TipoPortaDoAgente;
  throw new ErroDePlanta(
    `Tipo de porta “${String(v)}” não existe. Use: ${TIPOS_DE_PORTA_DO_AGENTE.join(', ')}.`,
  );
}

function exigirTipoDePoco(v: unknown): TipoPoco {
  if (v === undefined) return 'lava';
  if (typeof v === 'string' && (TIPOS_DE_POCO as readonly string[]).includes(v))
    return v as TipoPoco;
  throw new ErroDePlanta(
    `Tipo de poço “${String(v)}” não existe. Use: ${TIPOS_DE_POCO.join(', ')}.`,
  );
}

function aplicarUma(m: Mapa, o: Record<string, unknown>, r: number): { mapa: Mapa; feito: string } {
  const q = (p: Ponto): string => emQuadrados(p, r);
  switch (o['op']) {
    case 'piso':
    case 'vazio': {
      const de = exigirPonto(o['de'], 'de', m, r);
      const ate = exigirPonto(o['ate'], 'ate', m, r);
      exigirRetangulo(de, ate, r);
      const piso = o['op'] === 'piso';
      const area = (Math.abs(ate[0] - de[0]) * Math.abs(ate[1] - de[1])) / (r * r);
      return {
        mapa: marcarPoco(pintar(m, de, ate, piso), de, ate, null),
        feito: `${piso ? 'piso' : 'vazio'} de ${q(de)} a ${q(ate)} (${area} quadrados)`,
      };
    }
    case 'poco': {
      const de = exigirPonto(o['de'], 'de', m, r);
      const ate = exigirPonto(o['ate'], 'ate', m, r);
      exigirRetangulo(de, ate, r);
      const tipo = exigirTipoDePoco(o['tipo']);
      const area = (Math.abs(ate[0] - de[0]) * Math.abs(ate[1] - de[1])) / (r * r);
      return {
        mapa: marcarPoco(pintar(m, de, ate, true), de, ate, tipo),
        feito: `poço de ${tipo} de ${q(de)} a ${q(ate)} (${area} quadrados)`,
      };
    }
    case 'coluna': {
      const em = o['em'];
      if (
        !Array.isArray(em) ||
        em.length !== 2 ||
        !em.every((n) => typeof n === 'number' && Number.isFinite(n))
      )
        throw new ErroDePlanta('“em” precisa ser [x, y]: o centro da coluna, em quadrados.');
      const [x, y] = em as [number, number];
      if (x < 0 || y < 0 || x > m.largura / r || y > m.altura / r)
        throw new ErroDePlanta(
          `A coluna em [${x}, ${y}] fica fora do mapa (0 a ${m.largura / r} em x, 0 a ${m.altura / r} em y).`,
        );
      const d = o['diametro'] === undefined ? DIAMETRO_DA_COLUNA : Number(o['diametro']);
      if (!Number.isFinite(d) || d < DIAMETRO_MINIMO || d > DIAMETRO_MAXIMO)
        throw new ErroDePlanta(
          `Diâmetro ${String(o['diametro'])}: use de ${DIAMETRO_MINIMO} a ${DIAMETRO_MAXIMO} quadrados.`,
        );
      const peca: Peca = {
        ...novaPeca('coluna', { x, y }),
        largura: Math.round(d * 100) / 100,
        profundidade: Math.round(d * 100) / 100,
      };
      return {
        mapa: adicionarPeca(m, peca),
        feito: `coluna ${peca.id} em [${x}, ${y}], diâmetro ${peca.largura}`,
      };
    }
    case 'parede': {
      const de = exigirPonto(o['de'], 'de', m, r);
      const ate = exigirPonto(o['ate'], 'ate', m, r);
      exigirReto(de, ate, 'Parede', r);
      return {
        mapa: adicionarParedeFina(m, de, ate),
        feito: `parede de ${q(de)} a ${q(ate)}`,
      };
    }
    case 'abrir': {
      const de = exigirPonto(o['de'], 'de', m, r);
      const ate = exigirPonto(o['ate'], 'ate', m, r);
      exigirReto(de, ate, 'Vão', r);
      return {
        mapa: abrirVao(m, de, ate),
        feito: `vão aberto de ${q(de)} a ${q(ate)}`,
      };
    }
    case 'porta': {
      const de = exigirPonto(o['de'], 'de', m, r);
      const ate = exigirPonto(o['ate'], 'ate', m, r);
      exigirReto(de, ate, 'Porta', r);
      if (comprimento(de, ate) > 4 * r)
        throw new ErroDePlanta(
          `Porta de ${q(de)} a ${q(ate)} tem mais de 4 quadrados: para uma passagem larga sem porta, use “abrir”.`,
        );
      const tipo = exigirTipo(o['tipo']);
      return {
        mapa: adicionarPorta(m, de, ate, tipo),
        feito: `porta (${tipo}) de ${q(de)} a ${q(ate)}`,
      };
    }
    case 'apagar': {
      const id = String(o['id'] ?? '');
      if (m.paredes.some((w) => w.id === id))
        return { mapa: apagar(m, 'parede', id), feito: `parede ${id} apagada` };
      if (m.portas.some((p) => p.id === id))
        return {
          mapa: trocarPortaPorParede(m, id),
          feito: `porta ${id} trocada por parede`,
        };
      if (m.pecas.some((p) => p.id === id))
        return { mapa: apagarPeca(m, id), feito: `peça ${id} apagada` };
      throw new ErroDePlanta(
        `Não existe parede, porta nem coluna com id “${id}”. Veja os ids em ver_mapa.`,
      );
    }
    case 'mudar_porta': {
      const id = String(o['id'] ?? '');
      const p = m.portas.find((q) => q.id === id);
      if (!p) throw new ErroDePlanta(`Não existe porta com id “${id}”. Veja os ids em ver_mapa.`);
      const mudanca: Partial<Porta> = {};
      if (o['tipo'] !== undefined) Object.assign(mudanca, dadosDoTipo(exigirTipo(o['tipo'])));
      if (typeof o['aberta'] === 'boolean') mudanca.aberta = o['aberta'];
      if (typeof o['trancada'] === 'boolean') mudanca.trancada = o['trancada'];
      return {
        mapa: { ...m, portas: m.portas.map((q) => (q.id === id ? { ...q, ...mudanca } : q)) },
        feito: `porta ${id} alterada`,
      };
    }
    case 'responder_comentario': {
      const id = String(o['id'] ?? '');
      const lista = m.comentarios ?? [];
      if (!lista.some((c) => c.id === id))
        throw new ErroDePlanta(`Não existe comentário com id “${id}”. Veja em ver_comentarios.`);
      const resposta = String(o['resposta'] ?? '')
        .trim()
        .slice(0, 1000);
      if (!resposta) throw new ErroDePlanta('Escreva a resposta do comentário.');
      const resolvido = o['resolvido'] !== false;
      const comentarios: Comentario[] = lista.map((c) =>
        c.id === id ? { ...c, resposta, resolvido } : c,
      );
      return { mapa: { ...m, comentarios }, feito: `comentário ${id} respondido` };
    }
    default:
      throw new ErroDePlanta(
        `Operação “${String(o['op'])}” não existe. Use: piso, vazio, poco, coluna, parede, abrir, porta, apagar, mudar_porta, responder_comentario.`,
      );
  }
}

/** Limite de operações numa chamada. */
export const MAX_OPERACOES = 300;

/**
 * Aplica as operações em ordem, todas ou nenhuma: se uma falhar, o erro diz qual e o mapa não muda.
 */
export function aplicarOperacoes(mapa: Mapa, operacoes: unknown): ResultadoOperacoes {
  if (!Array.isArray(operacoes) || !operacoes.length)
    throw new ErroDePlanta('Envie uma lista “operacoes” com pelo menos uma operação.');
  if (operacoes.length > MAX_OPERACOES)
    throw new ErroDePlanta(`No máximo ${MAX_OPERACOES} operações por chamada.`);
  const r = resolucaoDoPiso(mapa);
  let m = emCelulas(mapa, r);
  const feitas: string[] = [];
  for (const [i, o] of operacoes.entries()) {
    if (!o || typeof o !== 'object' || Array.isArray(o))
      throw new ErroDePlanta(`Operação ${i + 1}: precisa ser um objeto com “op”.`);
    try {
      const feita = aplicarUma(m, o as Record<string, unknown>, r);
      m = feita.mapa;
      feitas.push(feita.feito);
    } catch (e) {
      if (e instanceof ErroDePlanta)
        throw new ErroDePlanta(
          `Operação ${i + 1} (${String((o as { op?: unknown }).op)}): ${e.message} Nenhuma operação foi aplicada.`,
        );
      throw e;
    }
  }
  return { mapa: deCelulas(m, mapa, r), feitas };
}

// ---------- Leitura e conferência ----------

/** Regiões de piso ligadas entre si sem atravessar parede (portas ligam). */
export interface Regiao {
  quadrados: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  portas: number;
}

function bloqueada(m: Mapa, k: string, paredes: readonly Parede[]): boolean {
  return cobertaPor(meioDaAresta(k), paredes);
}

/** Regiões em quadrados (`quadrados` pode ter fração na resolução 2). */
export function regioesDoPiso(m: Mapa): Regiao[] {
  const r = resolucaoDoPiso(m);
  return regioesEmCelulas(emCelulas(m, r)).map((g) => ({
    ...g,
    quadrados: g.quadrados / (r * r),
    x0: g.x0 / r,
    y0: g.y0 / r,
    x1: g.x1 / r,
    y1: g.y1 / r,
  }));
}

function regioesEmCelulas(m: Mapa): Regiao[] {
  const bits = lerPisoDesenhado(m);
  const visto = new Uint8Array(bits.length);
  const regioes: Regiao[] = [];
  for (let i = 0; i < bits.length; i++) {
    if (!bits[i] || visto[i]) continue;
    const r: Regiao = {
      quadrados: 0,
      x0: Infinity,
      y0: Infinity,
      x1: -Infinity,
      y1: -Infinity,
      portas: 0,
    };
    const fila = [i];
    visto[i] = 1;
    const portasVistas = new Set<string>();
    while (fila.length) {
      const j = fila.pop()!;
      const x = j % m.largura;
      const y = Math.floor(j / m.largura);
      r.quadrados++;
      r.x0 = Math.min(r.x0, x);
      r.y0 = Math.min(r.y0, y);
      r.x1 = Math.max(r.x1, x + 1);
      r.y1 = Math.max(r.y1, y + 1);
      const vizinhos: [number, number, string][] = [
        [x + 1, y, arestaV(x + 1, y)],
        [x - 1, y, arestaV(x, y)],
        [x, y + 1, arestaH(x, y + 1)],
        [x, y - 1, arestaH(x, y)],
      ];
      for (const [nx, ny, k] of vizinhos) {
        const meio = meioDaAresta(k);
        const porta = m.portas.find((p) => distanciaAoSegmento(meio, p.a, p.b) < 1e-6);
        if (porta) portasVistas.add(porta.id);
        if (!ehPiso(m, bits, nx, ny) || porta || bloqueada(m, k, m.paredes)) continue;
        const n = ny * m.largura + nx;
        if (visto[n]) continue;
        visto[n] = 1;
        fila.push(n);
      }
    }
    r.portas = portasVistas.size;
    regioes.push(r);
  }
  return regioes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/** Problemas que o agente deve olhar: portas soltas e regiões sem saída. */
export function problemasDaPlanta(original: Mapa): string[] {
  const res = resolucaoDoPiso(original);
  const m = emCelulas(original, res);
  const bits = lerPisoDesenhado(m);
  const r: string[] = [];
  const q = (p: Ponto): string => emQuadrados(p, res);
  for (const p of m.portas) {
    const ar = arestasDoSegmento(p.a, p.b);
    if (!ar) continue;
    let ambos = 0;
    let nenhum = 0;
    for (const k of ar) {
      const { h, x, y } = lerAresta(k);
      const [a, b] = h
        ? [ehPiso(m, bits, x, y - 1), ehPiso(m, bits, x, y)]
        : [ehPiso(m, bits, x - 1, y), ehPiso(m, bits, x, y)];
      if (a && b) ambos++;
      if (!a && !b) nenhum++;
    }
    if (nenhum) r.push(`Porta ${p.id} de ${q(p.a)} a ${q(p.b)} não tem piso de nenhum lado.`);
    else if (ambos < ar.length)
      r.push(
        `Porta ${p.id} de ${q(p.a)} a ${q(p.b)} dá para o vazio de um lado (piso só de um lado).`,
      );
  }
  const regioes = regioesDoPiso(original);
  if (regioes.length > 1)
    for (const g of regioes)
      if (!g.portas)
        r.push(
          `Região de piso de [${g.x0}, ${g.y0}] a [${g.x1}, ${g.y1}] (${g.quadrados} quadrados) não tem porta nem passagem para o resto.`,
        );
  return r;
}

/** Símbolo de cada tipo de poço no piso em texto. */
export const SIMBOLO_DO_POCO: Record<TipoPoco, string> = { lava: '~', agua: '=', abismo: 'o' };

/**
 * Piso em texto, uma linha por fileira de células, com régua de coordenadas. Na resolução 2 cada caractere é meio
 * quadrado: a régua mostra o número do quadrado na primeira metade e ":" na segunda, e as linhas da segunda
 * metade levam ",5".
 */
export function pisoEmTexto(m: Mapa): string {
  const bits = lerPisoDesenhado(m);
  const pocos = pocosPorCelula(m);
  const r = resolucaoDoPiso(m);
  const colunas = m.largura * r;
  const xDa = (c: number): number => Math.floor(c / r);
  const meia = (c: number): boolean => c % r !== 0;
  const dezenas = Array.from({ length: colunas }, (_, c) =>
    !meia(c) && xDa(c) % 10 === 0 ? String(Math.floor(xDa(c) / 10) % 10) : ' ',
  ).join('');
  const unidades = Array.from({ length: colunas }, (_, c) =>
    meia(c) ? ':' : String(xDa(c) % 10),
  ).join('');
  const largo = r === 2 ? 5 : 3;
  const vazio = ' '.repeat(largo + 1);
  const linhas = [`${vazio}${dezenas}`, `${vazio}${unidades}`];
  for (let y = 0; y < m.altura * r; y++) {
    let s = '';
    for (let x = 0; x < colunas; x++) {
      const i = y * colunas + x;
      s += pocos[i] ? SIMBOLO_DO_POCO[pocos[i]] : bits[i] ? '#' : '.';
    }
    const rotulo = meia(y) ? `${xDa(y)},5` : String(xDa(y));
    linhas.push(`${rotulo.padStart(largo, ' ')} ${s}`);
  }
  return linhas.join('\n');
}

/** Descrição do estado atual, para o agente (ver_mapa). */
export function descreverPlanta(m: Mapa): string {
  const piso = contarPiso(m);
  const regioes = regioesDoPiso(m);
  const finas = m.paredes.filter((w) => !w.auto);
  const auto = m.paredes.filter((w) => w.auto).length;
  const porta = (p: Porta): string =>
    `- ${p.id}: de [${p.a.join(', ')}] a [${p.b.join(', ')}], ${p.secreta ? 'secreta' : p.tipo}${p.aberta ? ', aberta' : ''}${p.trancada ? ', trancada' : ''}`;
  const parede = (w: Parede): string => `- ${w.id}: de [${w.a.join(', ')}] a [${w.b.join(', ')}]`;
  const problemas = problemasDaPlanta(m);
  const pocos = Object.entries(contarPocos(m))
    .map(([t, n]) => `${t} ${n} quadrados (“${SIMBOLO_DO_POCO[t as TipoPoco]}”)`)
    .join(', ');
  const colunas = m.pecas.filter((p) => p.modelo === 'coluna');
  const outras = m.pecas.length - colunas.length;
  return [
    `Mapa “${m.nome}”: ${m.largura} × ${m.altura} quadrados (x de 0 a ${m.largura}, y de 0 a ${m.altura}; 1 quadrado = 1,5 m).`,
    `Piso: ${piso} quadrados em ${regioes.length} região(ões) separadas por paredes. Piso em texto (# = piso, . = vazio, ~ = lava, = = água, o = abismo; coluna = x, linha = y${resolucaoDoPiso(m) === 2 ? '; cada caractere é MEIO quadrado: ":" e ",5" marcam a segunda metade' : ' do quadrado'}):`,
    pisoEmTexto(m),
    `Poços (piso sem parede em volta, que não se atravessa): ${pocos || 'nenhum'}.`,
    `Colunas: ${colunas.length}${outras ? ` (e ${outras} outras peças, postas pelo mestre)` : ''}`,
    ...colunas.map(
      (p) =>
        `- ${p.id}: em [${p.x}, ${p.y}], diâmetro ${Math.round(medidasDaPeca(p).largura * 100) / 100}`,
    ),
    `Paredes da borda do piso (automáticas): ${auto} trechos.`,
    `Paredes avulsas (finas, ou que o mestre mexeu; não são refeitas sozinhas): ${finas.length}`,
    ...finas.map(parede),
    `Portas: ${m.portas.length}`,
    ...m.portas.map(porta),
    problemas.length
      ? `Problemas:\n${problemas.map((p) => `- ${p}`).join('\n')}`
      : 'Problemas: nenhum.',
  ].join('\n');
}
