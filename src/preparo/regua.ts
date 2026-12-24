/** Imagem inteira com régua em pixels da imagem original, para o agente marcar dois cantos do grid. */

const LADO_MAXIMO = 1500;
const MARGEM = 44;

/** Passo da régua: o menor de 10, 20, 50, 100… que deixa ao menos 50 px entre os números na tela. */
export function passoDaRegua(escala: number): number {
  for (let base = 10; ; base *= 10)
    for (const k of [1, 2, 5]) if (base * k * escala >= 50) return base * k;
}

export function desenharRegua(
  fonte: HTMLCanvasElement,
  larguraPx: number,
  alturaPx: number,
): Promise<Blob> {
  const escala = Math.min(2, LADO_MAXIMO / Math.max(larguraPx, alturaPx));
  const l = Math.round(larguraPx * escala);
  const a = Math.round(alturaPx * escala);
  const c = document.createElement('canvas');
  c.width = l + 2 * MARGEM;
  c.height = a + 2 * MARGEM;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('O navegador não conseguiu desenhar.');
  ctx.fillStyle = '#202020';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(fonte, MARGEM, MARGEM, l, a);
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,0,200,0.6)';
  ctx.fillStyle = '#fff';
  const passo = passoDaRegua(escala);
  ctx.beginPath();
  for (let x = 0; x <= larguraPx; x += passo) {
    const px = Math.round(MARGEM + x * escala) + 0.5;
    ctx.moveTo(px, MARGEM);
    ctx.lineTo(px, MARGEM + a);
    ctx.fillText(String(x), px, MARGEM / 2);
    ctx.fillText(String(x), px, c.height - MARGEM / 2);
  }
  for (let y = 0; y <= alturaPx; y += passo) {
    const py = Math.round(MARGEM + y * escala) + 0.5;
    ctx.moveTo(MARGEM, py);
    ctx.lineTo(MARGEM + l, py);
    ctx.fillText(String(y), MARGEM / 2, py);
    ctx.fillText(String(y), c.width - MARGEM / 2, py);
  }
  ctx.stroke();
  return new Promise((ok, falha) =>
    c.toBlob(
      (b) => (b ? ok(b) : falha(new Error('Não foi possível gerar a prévia.'))),
      'image/jpeg',
      0.88,
    ),
  );
}
