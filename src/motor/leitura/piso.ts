/**
 * Leitura de imagens, parte 2b: separa a imagem em piso e o resto (parede, rocha, vazio) a partir de exemplos
 * que o mestre clica.
 *
 * A imagem é lida numa grade de células, `CELULAS_POR_QUADRADO` por lado de quadrado, já alinhada ao grid.
 * Cada célula vira um vetor com a cor média e a textura (variação de brilho dentro dela). Cada exemplo clicado
 * junta as células em volta e vira um modelo (média e variância de cada medida); cada célula fica com a
 * classe do modelo mais parecido. Vários exemplos por classe cobrem pisos variados (lajes e tapete, por
 * exemplo). Por fim, um filtro de maioria tira os pontos isolados.
 */

import type { Brilho } from './colunas';

/** Resolução da leitura: células por lado de quadrado. */
export const CELULAS_POR_QUADRADO = 4;

/** Células lidas da imagem, em grade alinhada ao grid. A célula (0, 0) começa no quadrado (`x0`, `y0`). */
export interface Celulas {
  colunas: number;
  linhas: number;
  x0: number;
  y0: number;
  /** Cor média (R, G, B, 0–255), três valores por célula. */
  cor: Float32Array;
  /** Desvio padrão do brilho dentro da célula. */
  textura: Float32Array;
  /** 1 onde a célula cai dentro da imagem. */
  dentro: Uint8Array;
  /** Brilho da imagem na mesma grade, em resolução maior que a célula (para achar colunas). */
  brilho?: Brilho;
}

export type ClasseDeLeitura = 'piso' | 'parede';

/** Ponto clicado pelo mestre como exemplo de uma classe, em quadrados. */
export interface ExemploDeLeitura {
  classe: ClasseDeLeitura;
  x: number;
  y: number;
}

/**
 * Lê as células de uma imagem RGBA que já cobre a grade inteira, com `pxPorCelula` × `pxPorCelula` pixels
 * por célula. Pixels transparentes (fora da imagem original) não contam.
 */
export function celulasDeRGBA(
  rgba: ArrayLike<number>,
  colunas: number,
  linhas: number,
  pxPorCelula: number,
  x0: number,
  y0: number,
): Celulas {
  const n = colunas * linhas;
  const cor = new Float32Array(n * 3);
  const textura = new Float32Array(n);
  const dentro = new Uint8Array(n);
  const largura = colunas * pxPorCelula;
  for (let cy = 0; cy < linhas; cy++)
    for (let cx = 0; cx < colunas; cx++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let soma = 0;
      let soma2 = 0;
      let conta = 0;
      for (let j = 0; j < pxPorCelula; j++)
        for (let i = 0; i < pxPorCelula; i++) {
          const k = ((cy * pxPorCelula + j) * largura + cx * pxPorCelula + i) * 4;
          if ((rgba[k + 3] ?? 0) < 128) continue;
          const vr = rgba[k] ?? 0;
          const vg = rgba[k + 1] ?? 0;
          const vb = rgba[k + 2] ?? 0;
          const l = 0.299 * vr + 0.587 * vg + 0.114 * vb;
          r += vr;
          g += vg;
          b += vb;
          soma += l;
          soma2 += l * l;
          conta++;
        }
      const c = cy * colunas + cx;
      // Meia célula ou mais fora da imagem: a célula não é lida.
      if (conta * 2 < pxPorCelula * pxPorCelula) continue;
      dentro[c] = 1;
      cor[c * 3] = r / conta;
      cor[c * 3 + 1] = g / conta;
      cor[c * 3 + 2] = b / conta;
      const media = soma / conta;
      textura[c] = Math.sqrt(Math.max(0, soma2 / conta - media * media));
    }
  return { colunas, linhas, x0, y0, cor, textura, dentro };
}

/** Peso da textura frente à cor: um desvio de brilho conta como esta quantidade de unidades de cor. */
const PESO_TEXTURA = 1.5;

/** Medidas de uma célula: R, G, B e textura. */
function medidas(c: Celulas, i: number): [number, number, number, number] {
  return [
    c.cor[i * 3] ?? 0,
    c.cor[i * 3 + 1] ?? 0,
    c.cor[i * 3 + 2] ?? 0,
    (c.textura[i] ?? 0) * PESO_TEXTURA,
  ];
}

interface Modelo {
  classe: ClasseDeLeitura;
  media: number[];
  variancia: number[];
}

/** Variância mínima de cada medida: exemplos muito uniformes não viram um modelo estreito demais. */
const VARIANCIA_MINIMA = 64;

/** Raio, em quadrados, das células juntadas em volta de cada clique. */
export const RAIO_DO_EXEMPLO = 0.5;

function modeloDoExemplo(c: Celulas, e: ExemploDeLeitura): Modelo | null {
  const raio = RAIO_DO_EXEMPLO * CELULAS_POR_QUADRADO;
  const ccx = (e.x - c.x0) * CELULAS_POR_QUADRADO;
  const ccy = (e.y - c.y0) * CELULAS_POR_QUADRADO;
  const amostras: number[][] = [];
  for (let cy = Math.floor(ccy - raio); cy <= Math.ceil(ccy + raio); cy++)
    for (let cx = Math.floor(ccx - raio); cx <= Math.ceil(ccx + raio); cx++) {
      if (cx < 0 || cy < 0 || cx >= c.colunas || cy >= c.linhas) continue;
      if (Math.hypot(cx + 0.5 - ccx, cy + 0.5 - ccy) > raio) continue;
      const i = cy * c.colunas + cx;
      if (c.dentro[i]) amostras.push(medidas(c, i));
    }
  if (amostras.length === 0) return null;
  const media = [0, 0, 0, 0];
  for (const a of amostras) for (let k = 0; k < 4; k++) media[k] = (media[k] ?? 0) + (a[k] ?? 0);
  for (let k = 0; k < 4; k++) media[k] = (media[k] ?? 0) / amostras.length;
  const variancia = [0, 0, 0, 0];
  for (const a of amostras)
    for (let k = 0; k < 4; k++)
      variancia[k] = (variancia[k] ?? 0) + ((a[k] ?? 0) - (media[k] ?? 0)) ** 2;
  for (let k = 0; k < 4; k++)
    variancia[k] = Math.max(VARIANCIA_MINIMA, (variancia[k] ?? 0) / amostras.length);
  return { classe: e.classe, media, variancia };
}

/** Quão improvável é a célula para o modelo (menos o log da verossimilhança, a menos de constante). */
function distancia(m: Modelo, f: readonly number[]): number {
  let d = 0;
  for (let k = 0; k < 4; k++) {
    const v = m.variancia[k] ?? 1;
    d += ((f[k] ?? 0) - (m.media[k] ?? 0)) ** 2 / v + Math.log(v);
  }
  return d;
}

/**
 * Máscara de piso (1 = piso, 0 = resto ou fora da imagem), uma posição por célula. Precisa de ao menos um
 * exemplo de cada classe; sem isso, devolve `null`.
 */
export function classificarPiso(
  c: Celulas,
  exemplos: readonly ExemploDeLeitura[],
): Uint8Array | null {
  const modelos = exemplos.map((e) => modeloDoExemplo(c, e)).filter((m): m is Modelo => m !== null);
  if (!modelos.some((m) => m.classe === 'piso') || !modelos.some((m) => m.classe === 'parede'))
    return null;
  const n = c.colunas * c.linhas;
  const mascara = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!c.dentro[i]) continue;
    const f = medidas(c, i);
    let melhor: Modelo | null = null;
    let melhorD = Infinity;
    for (const m of modelos) {
      const d = distancia(m, f);
      if (d < melhorD) {
        melhorD = d;
        melhor = m;
      }
    }
    if (melhor?.classe === 'piso') mascara[i] = 1;
  }
  return limparMascara(mascara, c.colunas, c.linhas, c.dentro);
}

/**
 * Tira pontos isolados (sujeira, sombras, detalhes pintados): uma célula troca de classe quando pelo menos
 * 3/4 das vizinhas são da outra. Cantos de sala (3 de 8 vizinhas iguais) e bordas retas ficam como estão.
 */
export function limparMascara(
  mascara: Uint8Array,
  colunas: number,
  linhas: number,
  dentro?: Uint8Array,
  passes = 2,
): Uint8Array {
  let atual = mascara;
  for (let p = 0; p < passes; p++) {
    const prox = atual.slice();
    for (let y = 0; y < linhas; y++)
      for (let x = 0; x < colunas; x++) {
        const i = y * colunas + x;
        if (dentro && !dentro[i]) continue;
        let outras = 0;
        let total = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= colunas || yy >= linhas) continue;
            const j = yy * colunas + xx;
            if (dentro && !dentro[j]) continue;
            total++;
            if (atual[j] !== atual[i]) outras++;
          }
        if (total > 0 && outras * 4 >= total * 3) prox[i] = atual[i] ? 0 : 1;
      }
    atual = prox;
  }
  return atual;
}

/** Limiar de Otsu num histograma de 256 tons: o tom que melhor separa duas classes. */
function limiarOtsu(hist: ArrayLike<number>): { limiar: number; separacao: number } {
  let total = 0;
  let soma = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i] ?? 0;
    soma += i * (hist[i] ?? 0);
  }
  let pesoB = 0;
  let somaB = 0;
  let melhor = 0;
  let limiar = 128;
  for (let t = 0; t < 256; t++) {
    pesoB += hist[t] ?? 0;
    if (!pesoB) continue;
    const pesoF = total - pesoB;
    if (!pesoF) break;
    somaB += t * (hist[t] ?? 0);
    const mB = somaB / pesoB;
    const mF = (soma - somaB) / pesoF;
    const entre = pesoB * pesoF * (mB - mF) ** 2;
    if (entre > melhor) {
      melhor = entre;
      limiar = t;
    }
  }
  // Separação normalizada pela variância total (0 a 1).
  let varTotal = 0;
  const media = soma / (total || 1);
  for (let i = 0; i < 256; i++) varTotal += (hist[i] ?? 0) * (i - media) ** 2;
  return { limiar, separacao: varTotal > 0 ? melhor / total / varTotal : 0 };
}

/** Separação mínima entre os dois tons para a leitura automática valer a pena. */
const SEPARACAO_MINIMA = 0.5;

/**
 * Exemplos escolhidos sem o mestre, para a primeira leitura de uma imagem: separa as células em claras e
 * escuras (Otsu); a classe que mais aparece na borda da imagem é o resto (rocha, vazio, papel) e a outra é o
 * piso. Os exemplos são células no meio de áreas grandes de cada classe, espalhadas pela imagem. Devolve
 * `null` se a imagem não se divide bem em dois tons; aí o mestre marca os exemplos à mão.
 */
export function exemplosAutomaticos(c: Celulas, porClasse = 4): ExemploDeLeitura[] | null {
  const n = c.colunas * c.linhas;
  const lum = new Uint8Array(n);
  const hist = new Float64Array(256);
  for (let i = 0; i < n; i++) {
    if (!c.dentro[i]) continue;
    const l = Math.round(
      0.299 * (c.cor[i * 3] ?? 0) +
        0.587 * (c.cor[i * 3 + 1] ?? 0) +
        0.114 * (c.cor[i * 3 + 2] ?? 0),
    );
    lum[i] = l;
    hist[l] = (hist[l] ?? 0) + 1;
  }
  const { limiar, separacao } = limiarOtsu(hist);
  if (separacao < SEPARACAO_MINIMA) return null;
  const clara = (i: number): boolean => (lum[i] ?? 0) > limiar;
  // Quem domina a borda da imagem é o resto.
  let clarasNaBorda = 0;
  let borda = 0;
  // Borda da imagem: células lidas que encostam no lado de fora (a grade pode passar um pouco da imagem).
  const fora = (x: number, y: number): boolean =>
    x < 0 || y < 0 || x >= c.colunas || y >= c.linhas || !c.dentro[y * c.colunas + x];
  for (let y = 0; y < c.linhas; y++)
    for (let x = 0; x < c.colunas; x++) {
      const i = y * c.colunas + x;
      if (!c.dentro[i]) continue;
      if (!fora(x - 1, y) && !fora(x + 1, y) && !fora(x, y - 1) && !fora(x, y + 1)) continue;
      borda++;
      if (clara(i)) clarasNaBorda++;
    }
  const pisoEClaro = clarasNaBorda * 2 < borda;
  const ehPiso = (i: number): boolean => clara(i) === pisoEClaro;
  // Células no meio de áreas da mesma classe (raio de meio quadrado).
  const raio = Math.max(1, Math.round(CELULAS_POR_QUADRADO / 2));
  const candidatos: Record<ClasseDeLeitura, number[]> = { piso: [], parede: [] };
  for (let y = raio; y < c.linhas - raio; y++)
    for (let x = raio; x < c.colunas - raio; x++) {
      const i = y * c.colunas + x;
      if (!c.dentro[i]) continue;
      const classe = ehPiso(i);
      let igual = true;
      for (let dy = -raio; dy <= raio && igual; dy++)
        for (let dx = -raio; dx <= raio && igual; dx++) {
          const j = (y + dy) * c.colunas + x + dx;
          if (!c.dentro[j] || ehPiso(j) !== classe) igual = false;
        }
      if (igual) candidatos[classe ? 'piso' : 'parede'].push(i);
    }
  if (!candidatos.piso.length || !candidatos.parede.length) return null;
  const exemplos: ExemploDeLeitura[] = [];
  for (const classe of ['piso', 'parede'] as const) {
    // Espalha os exemplos: cada novo é o candidato mais longe dos já escolhidos.
    const lista = candidatos[classe];
    const escolhidos: number[] = [lista[Math.floor(lista.length / 2)] as number];
    while (escolhidos.length < Math.min(porClasse, lista.length)) {
      let melhor = -1;
      let melhorD = -1;
      for (const i of lista) {
        const x = i % c.colunas;
        const y = Math.floor(i / c.colunas);
        let d = Infinity;
        for (const j of escolhidos)
          d = Math.min(d, Math.hypot(x - (j % c.colunas), y - Math.floor(j / c.colunas)));
        if (d > melhorD) {
          melhorD = d;
          melhor = i;
        }
      }
      if (melhor < 0) break;
      escolhidos.push(melhor);
    }
    for (const i of escolhidos)
      exemplos.push({
        classe,
        x: c.x0 + ((i % c.colunas) + 0.5) / CELULAS_POR_QUADRADO,
        y: c.y0 + (Math.floor(i / c.colunas) + 0.5) / CELULAS_POR_QUADRADO,
      });
  }
  return exemplos;
}

/**
 * Lava e água funda pintadas na imagem são poços abertos, não parede: as células com essas cores (laranja vivo,
 * azul vivo) voltam a ser piso na máscara, para a leitura não levantar paredes em volta delas. Devolve a máscara
 * nova e quantas células mudaram.
 */
export function pocosComoPiso(
  c: Celulas,
  mascara: Uint8Array,
): { mascara: Uint8Array; celulas: number } {
  const nova = mascara.slice();
  let celulas = 0;
  for (let i = 0; i < nova.length; i++) {
    if (nova[i] || !c.dentro[i]) continue;
    const r = c.cor[i * 3] ?? 0;
    const g = c.cor[i * 3 + 1] ?? 0;
    const b = c.cor[i * 3 + 2] ?? 0;
    const lava = r > 170 && r - g > 60 && r - b > 110;
    const agua = b > 120 && b - r > 50 && b - g > 15;
    if (lava || agua) {
      nova[i] = 1;
      celulas++;
    }
  }
  return { mascara: nova, celulas };
}
