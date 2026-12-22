/**
 * Desenho simples sobre uma imagem RGBA bruta (retângulos, linhas, discos e texto), sem canvas e sem
 * dependências, para rodar no Worker. Os laços são enxutos: sem closures nem alocações por pixel.
 */

export interface Imagem {
  largura: number;
  altura: number;
  rgba: Uint8Array;
}

/** Cor RGBA, cada canal de 0 a 255 (a = opacidade). */
export type Cor = readonly [r: number, g: number, b: number, a: number];

/** Mistura (source-over, alfa não pré-multiplicado) a cor sobre o pixel que começa em `i`. */
function misturar(d: Uint8Array, i: number, r: number, g: number, b: number, a: number): void {
  if (a >= 255) {
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
    d[i + 3] = 255;
    return;
  }
  if (a <= 0) return;
  const da = d[i + 3]!;
  if (da === 255) {
    const ia = 255 - a;
    d[i] = (r * a + d[i]! * ia + 127) / 255;
    d[i + 1] = (g * a + d[i + 1]! * ia + 127) / 255;
    d[i + 2] = (b * a + d[i + 2]! * ia + 127) / 255;
    return;
  }
  // Destino translúcido: composição completa.
  const sa = a / 255;
  const dd = (da / 255) * (1 - sa);
  const oa = sa + dd;
  d[i] = (r * sa + d[i]! * dd) / oa;
  d[i + 1] = (g * sa + d[i + 1]! * dd) / oa;
  d[i + 2] = (b * sa + d[i + 2]! * dd) / oa;
  d[i + 3] = oa * 255 + 0.5;
}

function limitar(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Preenche o retângulo [x0,x1)×[y0,y1) em pixels (valores quebrados são arredondados). */
export function preencherRetangulo(
  img: Imagem,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cor: Cor,
): void {
  const xa = limitar(Math.round(Math.min(x0, x1)), 0, img.largura);
  const xb = limitar(Math.round(Math.max(x0, x1)), 0, img.largura);
  const ya = limitar(Math.round(Math.min(y0, y1)), 0, img.altura);
  const yb = limitar(Math.round(Math.max(y0, y1)), 0, img.altura);
  const [r, g, b, a] = cor;
  const d = img.rgba;
  const L = img.largura;
  for (let y = ya; y < yb; y++) {
    let i = (y * L + xa) * 4;
    for (let x = xa; x < xb; x++, i += 4) misturar(d, i, r, g, b, a);
  }
}

/** Linha grossa, sem suavização: pinta o pixel cujo centro está a até espessura/2 do segmento. */
export function linha(
  img: Imagem,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  espessura: number,
  cor: Cor,
): void {
  const meio = Math.max(espessura, 1) / 2;
  const xa = limitar(Math.floor(Math.min(x0, x1) - meio), 0, img.largura - 1);
  const xb = limitar(Math.ceil(Math.max(x0, x1) + meio), 0, img.largura - 1);
  const ya = limitar(Math.floor(Math.min(y0, y1) - meio), 0, img.altura - 1);
  const yb = limitar(Math.ceil(Math.max(y0, y1) + meio), 0, img.altura - 1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const comp2 = dx * dx + dy * dy;
  const inv = comp2 > 0 ? 1 / comp2 : 0;
  const r2 = meio * meio;
  const [r, g, b, a] = cor;
  const d = img.rgba;
  const L = img.largura;
  for (let y = ya; y <= yb; y++) {
    const py = y + 0.5 - y0;
    let i = (y * L + xa) * 4;
    for (let x = xa; x <= xb; x++, i += 4) {
      const px = x + 0.5 - x0;
      let t = (px * dx + py * dy) * inv;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = px - t * dx;
      const ey = py - t * dy;
      if (ex * ex + ey * ey <= r2) misturar(d, i, r, g, b, a);
    }
  }
}

/** Contorno de retângulo com a espessura dada (centrado nas bordas). */
export function contorno(
  img: Imagem,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  espessura: number,
  cor: Cor,
): void {
  linha(img, x0, y0, x1, y0, espessura, cor);
  linha(img, x1, y0, x1, y1, espessura, cor);
  linha(img, x1, y1, x0, y1, espessura, cor);
  linha(img, x0, y1, x0, y0, espessura, cor);
}

/** Disco cheio. */
export function disco(img: Imagem, cx: number, cy: number, raio: number, cor: Cor): void {
  const xa = limitar(Math.floor(cx - raio), 0, img.largura - 1);
  const xb = limitar(Math.ceil(cx + raio), 0, img.largura - 1);
  const ya = limitar(Math.floor(cy - raio), 0, img.altura - 1);
  const yb = limitar(Math.ceil(cy + raio), 0, img.altura - 1);
  const r2 = raio * raio;
  const [r, g, b, a] = cor;
  const d = img.rgba;
  const L = img.largura;
  for (let y = ya; y <= yb; y++) {
    const py = y + 0.5 - cy;
    let i = (y * L + xa) * 4;
    for (let x = xa; x <= xb; x++, i += 4) {
      const px = x + 0.5 - cx;
      if (px * px + py * py <= r2) misturar(d, i, r, g, b, a);
    }
  }
}

// Fonte 5x7: cada glifo são 7 linhas de 5 bits (bit 4 = coluna da esquerda).
const GLIFOS: Record<string, readonly number[]> = {
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x11, 0x19, 0x15, 0x13, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x11, 0x0a, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 0x0c, 0x0c],
  ',': [0, 0, 0, 0, 0x0c, 0x04, 0x08],
  ':': [0, 0x0c, 0x0c, 0, 0x0c, 0x0c, 0],
  '-': [0, 0, 0, 0x1f, 0, 0, 0],
  '+': [0, 0x04, 0x04, 0x1f, 0x04, 0x04, 0],
  '#': [0x0a, 0x0a, 0x1f, 0x0a, 0x1f, 0x0a, 0x0a],
  '?': [0x0e, 0x11, 0x01, 0x02, 0x04, 0, 0x04],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0, 0x04],
  '/': [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
};

/** Glifos por código ASCII (7 bytes cada); códigos sem glifo caem no '?'. */
const TABELA_GLIFOS = (() => {
  const t = new Uint8Array(128 * 7);
  for (let c = 0; c < 128; c++) {
    const ch = String.fromCharCode(c).toUpperCase();
    const g = GLIFOS[ch] ?? GLIFOS['?']!;
    for (let k = 0; k < 7; k++) t[c * 7 + k] = g[k]!;
  }
  return t;
})();

/** Maiúsculas sem acento; letras acentuadas viram a letra base (ç -> c). */
function normalizar(conteudo: string): string {
  return conteudo.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Largura em pixels do texto desenhado (sem o preenchimento do fundo). */
export function larguraDoTexto(conteudo: string, escala: number): number {
  const n = normalizar(conteudo).length;
  return n === 0 ? 0 : (n * 6 - 1) * escala;
}

/** Escreve texto com a fonte 5x7 embutida; (x, y) é o canto superior esquerdo. */
export function texto(
  img: Imagem,
  x: number,
  y: number,
  conteudo: string,
  escala: number,
  cor: Cor,
  fundo?: Cor,
): void {
  const s = normalizar(conteudo);
  if (s.length === 0) return;
  const e = Math.max(1, Math.round(escala));
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  if (fundo) {
    preencherRetangulo(
      img,
      x0 - e,
      y0 - e,
      x0 + larguraDoTexto(conteudo, e) + e,
      y0 + 7 * e + e,
      fundo,
    );
  }
  const [r, g, b, a] = cor;
  const d = img.rgba;
  const L = img.largura;
  const H = img.altura;
  for (let n = 0; n < s.length; n++) {
    const codigo = s.charCodeAt(n);
    const base = (codigo < 128 ? codigo : 63) * 7;
    const gx = x0 + n * 6 * e;
    for (let fila = 0; fila < 7; fila++) {
      const bits = TABELA_GLIFOS[base + fila]!;
      if (bits === 0) continue;
      for (let col = 0; col < 5; col++) {
        if ((bits & (16 >> col)) === 0) continue;
        const px0 = gx + col * e;
        const py0 = y0 + fila * e;
        const xa = px0 < 0 ? 0 : px0;
        const xb = px0 + e > L ? L : px0 + e;
        const ya = py0 < 0 ? 0 : py0;
        const yb = py0 + e > H ? H : py0 + e;
        for (let yy = ya; yy < yb; yy++) {
          let i = (yy * L + xa) * 4;
          for (let xx = xa; xx < xb; xx++, i += 4) misturar(d, i, r, g, b, a);
        }
      }
    }
  }
}

/**
 * Recorta o retângulo (sx, sy, l, a) de `img`, amplia `z` vezes com interpolação bilinear e põe numa imagem nova
 * com `margem` pixels de fundo `fundo` em volta.
 */
export function recortarAmpliado(
  img: Imagem,
  sx: number,
  sy: number,
  l: number,
  a: number,
  z: number,
  margem: number,
  fundo: Cor,
): Imagem {
  const largura = Math.round(l * z) + 2 * margem;
  const altura = Math.round(a * z) + 2 * margem;
  const rgba = new Uint8Array(largura * altura * 4);
  for (let i = 0; i < largura * altura; i++) rgba.set(fundo, i * 4);
  const pega = (x: number, y: number, c: number): number => {
    const cx = Math.min(img.largura - 1, Math.max(0, x));
    const cy = Math.min(img.altura - 1, Math.max(0, y));
    return img.rgba[(cy * img.largura + cx) * 4 + c] ?? 0;
  };
  for (let y = 0; y < Math.round(a * z); y++) {
    const fy = sy + (y + 0.5) / z - 0.5;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    for (let x = 0; x < Math.round(l * z); x++) {
      const fx = sx + (x + 0.5) / z - 0.5;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const o = ((y + margem) * largura + x + margem) * 4;
      for (let c = 0; c < 3; c++) {
        const v =
          (pega(x0, y0, c) * (1 - tx) + pega(x0 + 1, y0, c) * tx) * (1 - ty) +
          (pega(x0, y0 + 1, c) * (1 - tx) + pega(x0 + 1, y0 + 1, c) * tx) * ty;
        rgba[o + c] = Math.round(v);
      }
      rgba[o + 3] = 255;
    }
  }
  return { largura, altura, rgba };
}
