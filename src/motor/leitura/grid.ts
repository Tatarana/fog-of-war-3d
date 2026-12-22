/**
 * Leitura de imagens, parte 2a: acha o grid desenhado na imagem.
 *
 * Linhas de grid se repetem a intervalos iguais. Para cada eixo, soma a variação de brilho de cada coluna (ou
 * linha) da imagem, o que dá um perfil com picos onde há linhas. A autocorrelação desse perfil mostra o
 * intervalo que se repete (o lado do quadrado); dobrar o perfil nesse intervalo mostra onde as linhas caem (a
 * origem). Funciona com grid só dentro das salas, com linhas claras ou escuras, e ignora o que não se repete.
 *
 * Os perfis são calculados na resolução original (por faixas, sem guardar a imagem inteira); a busca do lado
 * usa uma cópia reduzida do perfil, e o ajuste final volta à resolução original.
 */
import type { Alinhamento } from '../tipos';

/** Menor lado de quadrado procurado, em px do perfil reduzido. */
export const LADO_MINIMO_DETECTAVEL = 10;

/** Comprimento máximo do perfil reduzido usado na busca do lado. */
const COMPRIMENTO_DE_BUSCA = 1600;

/** Blocos da compressão JPEG: as emendas deles se repetem a cada 8 px e imitam um grid. */
const BLOCO_JPEG = 8;

/** Variação de brilho somada por coluna (`x`) e por linha (`y`) da imagem. */
export interface Perfis {
  x: Float64Array;
  y: Float64Array;
}

export interface GridDetectado {
  alinhamento: Alinhamento;
  /** 0 a 1. Abaixo de `CONFIANCA_MINIMA`, o resultado é só um palpite. */
  confianca: number;
}

/** Nas imagens de teste, mapas com grid ficam acima de 0,35 e imagens sem grid abaixo de 0,16. */
export const CONFIANCA_MINIMA = 0.25;

/** Luminância (0–255) de um buffer RGBA. */
export function luminanciaRGBA(
  rgba: ArrayLike<number>,
  largura: number,
  altura: number,
): Float32Array {
  const n = largura * altura;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    lum[i] = 0.299 * (rgba[o] ?? 0) + 0.587 * (rgba[o + 1] ?? 0) + 0.114 * (rgba[o + 2] ?? 0);
  }
  return lum;
}

export function novosPerfis(largura: number, altura: number): Perfis {
  return {
    x: new Float64Array(Math.max(0, largura - 1)),
    y: new Float64Array(Math.max(0, altura - 1)),
  };
}

/**
 * Soma aos perfis uma faixa de `linhas` linhas da imagem (RGBA), começando na linha `y0`. `anterior` é a
 * luminância da última linha da faixa anterior (ou `null` na primeira); devolve a da última linha desta.
 */
export function acumularFaixa(
  perfis: Perfis,
  rgba: ArrayLike<number>,
  largura: number,
  y0: number,
  linhas: number,
  anterior: Float32Array | null,
): Float32Array {
  let acima = anterior;
  const atual = new Float32Array(largura);
  for (let j = 0; j < linhas; j++) {
    const o = j * largura * 4;
    for (let i = 0; i < largura; i++) {
      const k = o + i * 4;
      atual[i] = 0.299 * (rgba[k] ?? 0) + 0.587 * (rgba[k + 1] ?? 0) + 0.114 * (rgba[k + 2] ?? 0);
    }
    for (let i = 0; i + 1 < largura; i++)
      perfis.x[i] = (perfis.x[i] ?? 0) + Math.abs((atual[i + 1] ?? 0) - (atual[i] ?? 0));
    if (acima) {
      const linha = y0 + j - 1;
      let s = 0;
      for (let i = 0; i < largura; i++) s += Math.abs((atual[i] ?? 0) - (acima[i] ?? 0));
      perfis.y[linha] = (perfis.y[linha] ?? 0) + s;
    }
    acima = atual.slice();
  }
  return acima ?? atual;
}

/** Perfis de variação de brilho: `x[i]` soma |Δ| entre as colunas i e i+1; `y[j]`, entre as linhas j e j+1. */
export function perfisDeBorda(lum: ArrayLike<number>, largura: number, altura: number): Perfis {
  const x = new Float64Array(Math.max(0, largura - 1));
  const y = new Float64Array(Math.max(0, altura - 1));
  for (let j = 0; j < altura; j++) {
    const o = j * largura;
    for (let i = 0; i < largura; i++) {
      const v = lum[o + i] ?? 0;
      if (i + 1 < largura) x[i] = (x[i] ?? 0) + Math.abs((lum[o + i + 1] ?? 0) - v);
      if (j + 1 < altura) y[j] = (y[j] ?? 0) + Math.abs((lum[o + largura + i] ?? 0) - v);
    }
  }
  return { x, y };
}

/**
 * Comprime os valores (logaritmo) e tira o padrão de 8 px dos blocos JPEG. Sem a compressão, poucas bordas
 * fortes (paredes grossas, portas) abafam as linhas finas do grid, que são as que se repetem a intervalos
 * exatos; mas ela também realça as emendas fracas dos blocos JPEG, por isso o padrão médio de cada posição
 * dentro do bloco é subtraído. Um grid de lado múltiplo de 8 perde só uma parte pequena do sinal.
 */
function preparar(bruto: ArrayLike<number>): Float64Array {
  const p = Float64Array.from(bruto, (v) => Math.log1p(v));
  const soma = new Float64Array(BLOCO_JPEG);
  const conta = new Float64Array(BLOCO_JPEG);
  for (let i = 0; i < p.length; i++) {
    soma[i % BLOCO_JPEG] = (soma[i % BLOCO_JPEG] ?? 0) + (p[i] ?? 0);
    conta[i % BLOCO_JPEG] = (conta[i % BLOCO_JPEG] ?? 0) + 1;
  }
  return p.map((v, i) => v - (soma[i % BLOCO_JPEG] ?? 0) / (conta[i % BLOCO_JPEG] || 1));
}

/** Cópia reduzida do perfil: cada posição é a média de `fator` posições do original. */
function reduzirPerfil(p: Float64Array, fator: number): Float64Array {
  if (fator <= 1) return p;
  const n = Math.floor(p.length / fator);
  const r = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const a = Math.floor(j * fator);
    const b = Math.floor((j + 1) * fator);
    let s = 0;
    for (let i = a; i < b; i++) s += p[i] ?? 0;
    r[j] = s / Math.max(1, b - a);
  }
  return r;
}

/** Tira a tendência lenta (média móvel), deixando só os picos estreitos. */
function passaAlta(p: Float64Array, janela: number): Float64Array {
  const n = p.length;
  const acum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) acum[i + 1] = (acum[i] ?? 0) + (p[i] ?? 0);
  const r = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - janela);
    const b = Math.min(n, i + janela + 1);
    const media = ((acum[b] ?? 0) - (acum[a] ?? 0)) / (b - a);
    r[i] = Math.max(0, (p[i] ?? 0) - media);
  }
  return r;
}

/** Média com os vizinhos ([1, 2, 1]): numa imagem reduzida, a linha se espalha por dois pixels. */
function suavizar(p: Float64Array): Float64Array {
  return p.map((v, i) => ((p[i - 1] ?? v) + 2 * v + (p[i + 1] ?? v)) / 4);
}

/** Autocorrelação normalizada (1 = repetição perfeita) para deslocamentos de 0 a `max`. */
function autocorrelacao(p: Float64Array, max: number): Float64Array {
  const n = p.length;
  let media = 0;
  for (const v of p) media += v;
  media /= n || 1;
  const c = p.map((v) => v - media);
  let energia = 0;
  for (const v of c) energia += v * v;
  const r = new Float64Array(max + 1);
  if (energia === 0) return r;
  for (let k = 0; k <= max; k++) {
    let s = 0;
    for (let i = 0; i + k < n; i++) s += (c[i] ?? 0) * (c[i + k] ?? 0);
    // Compensa a sobreposição menor nos deslocamentos grandes.
    r[k] = (s / energia) * (n / Math.max(1, n - k));
  }
  return r;
}

/** Posição refinada do pico em `i` por uma parábola nos vizinhos. */
function picoFino(r: ArrayLike<number>, i: number): number {
  const a = r[i - 1];
  const b = r[i] ?? 0;
  const c = r[i + 1];
  if (a === undefined || c === undefined) return i;
  const d = a - 2 * b + c;
  return d < 0 ? i + (0.5 * (a - c)) / d : i;
}

interface Periodo {
  lado: number;
  forca: number;
}

/**
 * Intervalo que mais se repete no perfil. Entre os picos fortes da autocorrelação, fica com o menor (os
 * múltiplos do lado também se repetem) e o refina pelos picos dos múltiplos.
 */
function acharPeriodo(perfil: Float64Array): Periodo | null {
  // `perfil` já vem preparado e reduzido.
  const n = perfil.length;
  const max = Math.floor(n / 3);
  if (max < LADO_MINIMO_DETECTAVEL * 2) return null;
  const p = suavizar(passaAlta(perfil, 6));
  const r = autocorrelacao(p, max);
  const picos: number[] = [];
  for (let k = LADO_MINIMO_DETECTAVEL; k < max; k++) {
    const v = r[k] ?? 0;
    if (v > 0 && v >= (r[k - 1] ?? 0) && v > (r[k + 1] ?? 0)) picos.push(k);
  }
  if (picos.length === 0) return null;
  let melhor = 0;
  for (const k of picos) melhor = Math.max(melhor, r[k] ?? 0);
  const fundamental = picos.find((k) => (r[k] ?? 0) >= 0.6 * melhor);
  if (fundamental === undefined) return null;
  let lado = picoFino(r, fundamental);
  // Refino gradual: o pico do m-ésimo múltiplo, dividido por m, erra m vezes menos. Cada passo procura perto
  // da previsão do anterior, para nunca pular para o pico vizinho.
  const forcaBase = r[fundamental] ?? 0;
  for (let m = 2; lado * m + 3 < max; m++) {
    const alvo = Math.round(lado * m);
    let k = alvo;
    for (let d = -2; d <= 2; d++) if ((r[alvo + d] ?? 0) > (r[k] ?? 0)) k = alvo + d;
    const ehPico = (r[k] ?? 0) >= (r[k - 1] ?? 0) && (r[k] ?? 0) >= (r[k + 1] ?? 0);
    if (!ehPico || (r[k] ?? 0) < 0.3 * forcaBase) continue;
    lado = picoFino(r, k) / m;
  }
  return { lado, forca: Math.min(1, Math.max(0, r[fundamental] ?? 0)) };
}

/**
 * Componente de Fourier do perfil (já filtrado) no período `periodo`: a fase dá onde caem as linhas
 * (0 ≤ fase < periodo), com precisão de fração de pixel; a `nitidez` (0 a 1) é maior quando todas as bordas
 * somam na mesma direção. Uma linha grossa tem duas bordas, e a média delas é o meio da linha.
 */
function componente(p: Float64Array, periodo: number): { fase: number; nitidez: number } {
  const w = (2 * Math.PI) / periodo;
  // Gira um fasor em vez de calcular seno e cosseno a cada posição. A borda entre i e i+1 fica em i + 1.
  const passoRe = Math.cos(w);
  const passoIm = Math.sin(w);
  let zRe = passoRe;
  let zIm = passoIm;
  let re = 0;
  let im = 0;
  let total = 0;
  for (let i = 0; i < p.length; i++) {
    const v = p[i] ?? 0;
    if (v !== 0) {
      re += v * zRe;
      im += v * zIm;
      total += v;
    }
    const t = zRe * passoRe - zIm * passoIm;
    zIm = zRe * passoIm + zIm * passoRe;
    zRe = t;
  }
  const fase = (((Math.atan2(im, re) / w) % periodo) + periodo) % periodo;
  return { fase, nitidez: total > 0 ? Math.hypot(re, im) / total : 0 };
}

/**
 * Quanto as bordas se concentram nas posições do grid de lado `lado`, somando os harmônicos. Só a componente
 * fundamental ficaria enviesada quando há várias famílias de bordas (linhas, bordas de parede, portas); os
 * harmônicos estreitam o pico e o devolvem ao lugar certo.
 */
function concentracao(px: Float64Array, py: Float64Array, lado: number): number {
  const harmonicos = Math.max(1, Math.min(8, Math.floor(lado / 3)));
  let n = 0;
  for (let h = 1; h <= harmonicos; h++)
    n += componente(px, lado / h).nitidez + componente(py, lado / h).nitidez;
  return n;
}

/**
 * Ajuste final, na resolução original: testa lados vizinhos e fica com o que mais concentra as bordas nos dois
 * eixos (um erro pequeno no lado, somado ao longo da imagem, deslocaria a origem). A origem vem da fase da
 * componente fundamental.
 */
function refinarPelaFase(
  x: Float64Array,
  y: Float64Array,
  lado: number,
  janela: number,
  faixa = 0.05,
): { lado: number; faseX: number; faseY: number; nitidez: number } {
  const px = passaAlta(x, janela);
  const py = passaAlta(y, janela);
  const varrer = (centro: number, passo: number, passos: number): number => {
    let melhor = centro;
    let melhorN = -1;
    for (let i = -passos; i <= passos; i++) {
      const l = centro + i * passo;
      const n = concentracao(px, py, l);
      if (n > melhorN) {
        melhorN = n;
        melhor = l;
      }
    }
    return melhor;
  };
  // Grosso (±5%, cobre o erro da busca na cópia reduzida e de picos que caem entre dois pixels), médio e fino.
  const grosso = varrer(lado, lado * 0.002, Math.round(faixa / 0.002));
  const medio = varrer(grosso, lado * 0.0004, 5);
  const l = varrer(medio, lado * 0.00005, 8);
  const cx = componente(px, l);
  const cy = componente(py, l);
  return { lado: l, faseX: cx.fase, faseY: cy.fase, nitidez: Math.min(cx.nitidez, cy.nitidez) };
}

/** Acha o grid a partir dos perfis da imagem. Devolve `null` se não houver nada que se repita. */
export function detectarGridPelosPerfis(perfis: Perfis): GridDetectado | null {
  const x = preparar(perfis.x);
  const y = preparar(perfis.y);
  const fator = Math.max(1, Math.max(x.length, y.length) / COMPRIMENTO_DE_BUSCA);
  const px = acharPeriodo(reduzirPerfil(x, fator));
  const py = acharPeriodo(reduzirPerfil(y, fator));
  if (!px && !py) return null;
  let lado: number;
  let forca: number;
  if (px && py) {
    const razao = px.lado / py.lado;
    if (Math.abs(razao - 1) <= 0.04) {
      lado = (px.lado * px.forca + py.lado * py.forca) / (px.forca + py.forca);
      forca = Math.min(px.forca, py.forca);
    } else {
      // Eixos discordam: fica com o mais forte, com confiança reduzida.
      const forte = px.forca >= py.forca ? px : py;
      lado = forte.lado;
      forca = forte.forca * 0.5;
    }
  } else {
    const so = (px ?? py) as Periodo;
    lado = so.lado;
    forca = so.forca * 0.6;
  }
  const fino = refinarPelaFase(x, y, lado * fator, Math.max(6, Math.round(6 * fator)));
  return {
    alinhamento: { pxPorQuadrado: fino.lado, origemX: fino.faseX, origemY: fino.faseY },
    // A repetição (autocorrelação) e a concentração das bordas no grid final medem coisas parecidas; cada uma
    // falha em casos diferentes, por isso vale a maior.
    confianca: Math.max(forca, fino.nitidez),
  };
}

/** Acha o grid em uma imagem de luminância. Devolve `null` se não houver nada que se repita. */
export function detectarGrid(
  lum: ArrayLike<number>,
  largura: number,
  altura: number,
): GridDetectado | null {
  return detectarGridPelosPerfis(perfisDeBorda(lum, largura, altura));
}

/** Converte um alinhamento achado numa imagem reduzida para a imagem original (`fator` = original / reduzida). */
export function escalarAlinhamento(al: Alinhamento, fator: number): Alinhamento {
  return {
    pxPorQuadrado: al.pxPorQuadrado * fator,
    origemX: al.origemX * fator,
    origemY: al.origemY * fator,
  };
}

/** Quanto o chute pode errar o lado no refino a partir dos cliques do mestre (fração do lado). */
export const FAIXA_DO_REFINO = 0.15;
const FAIXA_LARGA_DO_REFINO = 0.35;
const NITIDEZ_BOA_NO_REFINO = 0.12;

/**
 * Refina um grid aproximado (o mestre marcou um quadrado na imagem): procura o lado que mais concentra as bordas
 * da imagem a até `FAIXA_DO_REFINO` do chute e põe a origem na linha mais perto do ponto clicado. Devolve
 * `null` se o chute for pequeno demais para medir.
 */
export function refinarGridPerto(perfis: Perfis, chute: Alinhamento): GridDetectado | null {
  if (!(chute.pxPorQuadrado >= LADO_MINIMO_DETECTAVEL / 2)) return null;
  const x = preparar(perfis.x);
  const y = preparar(perfis.y);
  let fino = refinarPelaFase(x, y, chute.pxPorQuadrado, 6, FAIXA_DO_REFINO);
  // Encaixe fraco: o clique pode ter errado mais (quadrado pequeno na tela). Tenta uma faixa maior.
  if (fino.nitidez < NITIDEZ_BOA_NO_REFINO) {
    // Sementes espalhadas pela faixa larga, cada uma com busca curta; vence a que mais concentra as bordas
    // na componente fundamental (a soma dos harmônicos favorece lados errados que coincidem com outras bordas).
    for (let k = -3; k <= 3; k++) {
      if (k === 0) continue;
      const semente = chute.pxPorQuadrado * (1 + (k * FAIXA_LARGA_DO_REFINO) / 3);
      const r = refinarPelaFase(x, y, semente, 6, FAIXA_LARGA_DO_REFINO / 6);
      if (r.nitidez > fino.nitidez) fino = r;
    }
  }
  const l = fino.lado;
  const perto = (fase: number, clique: number): number => {
    const o = fase + Math.round((clique - fase) / l) * l;
    return ((o % l) + l) % l;
  };
  return {
    alinhamento: {
      pxPorQuadrado: l,
      origemX: perto(fino.faseX, chute.origemX),
      origemY: perto(fino.faseY, chute.origemY),
    },
    confianca: fino.nitidez,
  };
}
