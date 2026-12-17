/**
 * Mapa de exemplo, desenhado na hora: permite testar sem ter uma imagem à mão. É fictício e não vem de
 * nenhuma campanha. O grid pintado tem 48 px e começa deslocado, para o alinhamento ter o que corrigir.
 */

export const EXEMPLO_PX_POR_QUADRADO = 48;
export const EXEMPLO_ORIGEM = { x: 21, y: 14 } as const;

/** Salas e corredores, em quadrados do grid pintado. */
const AREAS: [x: number, y: number, w: number, h: number][] = [
  [2, 2, 8, 6],
  [10, 4, 6, 2],
  [16, 1, 9, 9],
  [5, 8, 2, 5],
  [2, 13, 10, 7],
  [12, 15, 7, 2],
  [19, 12, 7, 9],
  [20, 10, 2, 2],
];

const PORTAS: [x: number, y: number, vertical: boolean][] = [
  [10, 4.5, true],
  [16, 4.5, true],
  [5.5, 8, false],
  [5.5, 13, false],
  [12, 15.5, true],
  [19, 15.5, true],
  [20.5, 10, false],
  [20.5, 12, false],
];

/** Gerador pseudoaleatório determinístico (mulberry32): o exemplo sai sempre igual. */
function aleatorio(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function desenharMapaDeExemplo(): HTMLCanvasElement {
  const g = EXEMPLO_PX_POR_QUADRADO;
  const { x: ox, y: oy } = EXEMPLO_ORIGEM;
  const canvas = document.createElement('canvas');
  canvas.width = ox + 28 * g;
  canvas.height = oy + 22 * g;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('O navegador não conseguiu desenhar o mapa de exemplo.');
  const r = aleatorio(7);
  const px = (q: number, o: number): number => o + q * g;

  // Rocha ao redor.
  ctx.fillStyle = '#1b1a1f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.03})`;
    ctx.fillRect(r() * canvas.width, r() * canvas.height, 2 + r() * 3, 2 + r() * 3);
  }

  // Piso de lajes, com variação de tom por quadrado.
  for (const [x, y, w, h] of AREAS) {
    for (let i = 0; i < w; i++)
      for (let j = 0; j < h; j++) {
        const tom = 150 + Math.floor(r() * 28);
        ctx.fillStyle = `rgb(${tom},${tom - 12},${tom - 30})`;
        ctx.fillRect(px(x + i, ox), px(y + j, oy), g, g);
      }
  }

  // Linhas do grid sobre o piso.
  ctx.strokeStyle = 'rgba(40,30,20,0.45)';
  ctx.lineWidth = 1;
  for (const [x, y, w, h] of AREAS) {
    ctx.beginPath();
    for (let i = 0; i <= w; i++) {
      ctx.moveTo(px(x + i, ox) + 0.5, px(y, oy));
      ctx.lineTo(px(x + i, ox) + 0.5, px(y + h, oy));
    }
    for (let j = 0; j <= h; j++) {
      ctx.moveTo(px(x, ox), px(y + j, oy) + 0.5);
      ctx.lineTo(px(x + w, ox), px(y + j, oy) + 0.5);
    }
    ctx.stroke();
  }

  // Paredes: contorno grosso de cada área. Áreas vizinhas se ligam pelas portas.
  ctx.strokeStyle = '#0b0a0c';
  ctx.lineWidth = 7;
  for (const [x, y, w, h] of AREAS) ctx.strokeRect(px(x, ox), px(y, oy), w * g, h * g);

  // Portas: retângulo de madeira atravessando a parede.
  for (const [x, y, vertical] of PORTAS) {
    const cx = px(x, ox);
    const cy = px(y, oy);
    const [w, h] = vertical ? [12, g * 0.8] : [g * 0.8, 12];
    ctx.fillStyle = '#7a4a22';
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    ctx.strokeStyle = '#2a170a';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
  }

  // Detalhes: um pilar e uma mesa.
  ctx.fillStyle = '#4b4650';
  ctx.beginPath();
  ctx.arc(px(20.5, ox), px(5.5, oy), g * 0.45, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = '#6b4424';
  ctx.fillRect(px(5, ox), px(15, oy), g * 2, g);
  return canvas;
}
