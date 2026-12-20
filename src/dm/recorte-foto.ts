/**
 * Recorte da foto da miniatura (etapa 5, versão simples): tira o fundo, corta na figura e reduz.
 *
 * Feito no navegador, sem serviço externo. Serve para a foto tirada contra um fundo liso (uma folha, uma
 * parede): a cor do fundo é a das bordas da foto, e o que estiver ligado à borda com cor parecida sai. Uma
 * imagem que já vem com transparência (um PNG recortado) fica como está.
 */

/** Altura máxima da foto guardada, em pixels. */
export const ALTURA_DA_FOTO = 512;
/** Lado máximo da imagem trabalhada (o recorte não precisa da foto inteira da câmera). */
const LADO_DE_TRABALHO = 720;

export interface FotoCarregada {
  /** Pixels da foto reduzida ao tamanho de trabalho. */
  dados: ImageData;
  /** A imagem já tem transparência nas bordas: não precisa tirar o fundo. */
  jaRecortada: boolean;
}

/** Abre a imagem e a reduz ao tamanho de trabalho. */
export async function carregarFoto(arquivo: Blob): Promise<FotoCarregada> {
  const bmp = await createImageBitmap(arquivo);
  const s = Math.min(1, LADO_DE_TRABALHO / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s));
  const h = Math.max(1, Math.round(bmp.height * s));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('O navegador não conseguiu abrir a foto.');
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const dados = ctx.getImageData(0, 0, w, h);
  let transparentes = 0;
  const borda = indicesDaBorda(w, h);
  for (const i of borda) if ((dados.data[i * 4 + 3] ?? 255) < 16) transparentes++;
  return { dados, jaRecortada: transparentes > borda.length * 0.5 };
}

function indicesDaBorda(w: number, h: number): number[] {
  const r: number[] = [];
  for (let x = 0; x < w; x++) r.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) r.push(y * w, y * w + w - 1);
  return r;
}

/** Cor do fundo: a mediana de cada canal nas bordas. */
function corDoFundo(d: ImageData): [number, number, number] {
  const borda = indicesDaBorda(d.width, d.height);
  const canal = (k: number): number => {
    const v = borda.map((i) => d.data[i * 4 + k] ?? 0).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)] ?? 0;
  };
  return [canal(0), canal(1), canal(2)];
}

/**
 * Máscara da figura (255 = figura, 0 = fundo). `tolerancia` (0 a 150) é a distância de cor aceita como
 * fundo; 0 não tira nada.
 */
export function mascaraDaFigura(d: ImageData, tolerancia: number): Uint8Array {
  const { width: w, height: h, data } = d;
  const mascara = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mascara[i] = (data[i * 4 + 3] ?? 0) < 16 ? 0 : 255;
  if (tolerancia <= 0) return mascara;
  const [fr, fg, fb] = corDoFundo(d);
  const limite = tolerancia * tolerancia;
  const ehFundo = (i: number): boolean => {
    const r = (data[i * 4] ?? 0) - fr;
    const g = (data[i * 4 + 1] ?? 0) - fg;
    const b = (data[i * 4 + 2] ?? 0) - fb;
    return r * r + g * g + b * b <= limite;
  };
  // Preenche a partir das bordas: só sai o fundo ligado à borda (o branco do olho da figura fica).
  const fila = new Int32Array(w * h);
  let ini = 0;
  let fim = 0;
  for (const i of indicesDaBorda(w, h))
    if (mascara[i] && ehFundo(i)) {
      mascara[i] = 0;
      fila[fim++] = i;
    }
  while (ini < fim) {
    const i = fila[ini++]!;
    const x = i % w;
    const vizinhos = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
    for (const v of vizinhos)
      if (v >= 0 && v < w * h && mascara[v] && ehFundo(v)) {
        mascara[v] = 0;
        fila[fim++] = v;
      }
  }
  return mascara;
}

/**
 * A foto pronta: fundo transparente (com a borda suavizada), cortada na figura e reduzida a no máximo
 * `ALTURA_DA_FOTO` de altura. `null` se não sobrou figura.
 */
export function recortar(d: ImageData, mascara: Uint8Array): OffscreenCanvas | null {
  const { width: w, height: h } = d;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mascara[y * w + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const saida = new ImageData(new Uint8ClampedArray(d.data), w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // Borda suave: a média da máscara no 3×3.
      let soma = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          const yy = Math.min(h - 1, Math.max(0, y + dy));
          soma += mascara[yy * w + xx] ?? 0;
        }
      saida.data[i * 4 + 3] = Math.min(saida.data[i * 4 + 3] ?? 255, Math.round(soma / 9));
    }
  const tmp = new OffscreenCanvas(w, h);
  tmp.getContext('2d')?.putImageData(saida, 0, 0);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const s = Math.min(1, ALTURA_DA_FOTO / ch);
  const c = new OffscreenCanvas(Math.max(1, Math.round(cw * s)), Math.max(1, Math.round(ch * s)));
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(tmp, x0, y0, cw, ch, 0, 0, c.width, c.height);
  return c;
}

/** Codifica a foto recortada: WebP com transparência; PNG se o navegador não fizer WebP. */
export async function codificarFoto(c: OffscreenCanvas): Promise<Blob> {
  const webp = await c.convertToBlob({ type: 'image/webp', quality: 0.9 });
  return webp.type === 'image/webp' ? webp : c.convertToBlob({ type: 'image/png' });
}
