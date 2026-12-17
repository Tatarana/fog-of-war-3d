/**
 * Carrega a imagem do mapa para um canvas que a placa de vídeo aceite como textura.
 */

export interface ImagemCarregada {
  /** Canvas com a imagem, reduzida se passar do limite de textura. */
  canvas: HTMLCanvasElement;
  /** Tamanho ORIGINAL da imagem, em pixels. O alinhamento do grid usa sempre esse tamanho. */
  larguraPx: number;
  alturaPx: number;
}

/** Reduz a imagem, mantendo a proporção, para caber em `ladoMaximo`. */
export function tamanhoQueCabe(
  largura: number,
  altura: number,
  ladoMaximo: number,
): { largura: number; altura: number } {
  const k = Math.min(1, ladoMaximo / Math.max(largura, altura));
  return {
    largura: Math.max(1, Math.round(largura * k)),
    altura: Math.max(1, Math.round(altura * k)),
  };
}

/** Lê um arquivo de imagem. Falha com mensagem clara se o navegador não conseguir abri-lo. */
export async function carregarImagem(arquivo: Blob, ladoMaximo: number): Promise<ImagemCarregada> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(arquivo);
  } catch {
    throw new Error('Não foi possível abrir este arquivo como imagem. Use PNG, JPG ou WebP.');
  }
  const { width: larguraPx, height: alturaPx } = bitmap;
  const t = tamanhoQueCabe(larguraPx, alturaPx, ladoMaximo);
  const canvas = document.createElement('canvas');
  canvas.width = t.largura;
  canvas.height = t.altura;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('O navegador não conseguiu preparar a imagem.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, t.largura, t.altura);
  bitmap.close();
  return { canvas, larguraPx, alturaPx };
}
