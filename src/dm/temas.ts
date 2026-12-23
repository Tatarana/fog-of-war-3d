/**
 * Desenho do piso de um mapa em branco (etapa 3a), no estilo do tema (etapa 3b). O resultado é uma imagem
 * comum para a mesa, a névoa e a TV, como se fosse a imagem de um mapa importado.
 */
import {
  celulasDoPiso,
  lerPisoDesenhado,
  pocosPorCelula,
  temaDoMapa,
  type Mapa,
  type TipoPoco,
} from '../motor';

/** Lado de cada quadrado no desenho, em pixels (menor em mapas grandes, para caber na placa de vídeo). */
export function pxPorQuadradoDoDesenho(m: Mapa): number {
  return Math.max(16, Math.min(64, Math.floor(4096 / Math.max(m.largura, m.altura))));
}

/** Número pseudoaleatório estável para cada posição: o piso sai igual toda vez. */
function ruido(x: number, y: number, k = 0): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

const rgb = (c: readonly number[], d = 0): string =>
  `rgb(${Math.round((c[0] ?? 0) + d)},${Math.round((c[1] ?? 0) + d)},${Math.round((c[2] ?? 0) + d)})`;

export function desenharPisoDoTema(m: Mapa): HTMLCanvasElement {
  const t = temaDoMapa(m.tema);
  const L = pxPorQuadradoDoDesenho(m);
  const canvas = document.createElement('canvas');
  canvas.width = m.largura * L;
  canvas.height = m.altura * L;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  // Fundo: rocha ou vazio, com granulado.
  ctx.fillStyle = rgb(t.corFundo);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < (canvas.width * canvas.height) / 90; i++) {
    const x = ruido(i, 1) * canvas.width;
    const y = ruido(i, 2) * canvas.height;
    ctx.fillStyle = `rgba(255,255,255,${0.02 + ruido(i, 3) * 0.04})`;
    ctx.fillRect(x, y, 2 + ruido(i, 4) * 3, 2 + ruido(i, 5) * 3);
  }
  const bits = lerPisoDesenhado(m);
  const { r, colunas } = celulasDoPiso(m);
  // Na resolução 2 (meio quadrado), o desenho de cada quadrado com algum piso é recortado pelas células de piso.
  const temPiso = (qx: number, qy: number): boolean => {
    for (let dy = 0; dy < r; dy++)
      for (let dx = 0; dx < r; dx++) if (bits[(qy * r + dy) * colunas + qx * r + dx]) return true;
    return false;
  };
  ctx.save();
  if (r > 1) {
    const c = L / r;
    ctx.beginPath();
    for (let cy = 0; cy < m.altura * r; cy++)
      for (let cx = 0; cx < colunas; cx++)
        if (bits[cy * colunas + cx]) ctx.rect(cx * c, cy * c, c, c);
    ctx.clip();
  }
  for (let qy = 0; qy < m.altura; qy++)
    for (let qx = 0; qx < m.largura; qx++) {
      if (!temPiso(qx, qy)) continue;
      const x = qx * L;
      const y = qy * L;
      if (t.piso === 'lajes') {
        ctx.fillStyle = rgb(t.corPiso, (ruido(qx, qy) - 0.5) * 22);
        ctx.fillRect(x, y, L, L);
        // Manchas e desgaste.
        for (let k = 0; k < 6; k++) {
          ctx.fillStyle = `rgba(0,0,0,${0.04 + ruido(qx, qy, k) * 0.06})`;
          const r = L * (0.08 + ruido(qx, qy, k + 9) * 0.18);
          ctx.beginPath();
          ctx.arc(x + ruido(qx, qy, k + 3) * L, y + ruido(qx, qy, k + 6) * L, r, 0, 2 * Math.PI);
          ctx.fill();
        }
        ctx.strokeStyle = rgb(t.corJunta);
        ctx.lineWidth = Math.max(1, L / 24);
        ctx.strokeRect(x + 0.5, y + 0.5, L - 1, L - 1);
      } else if (t.piso === 'tabuas') {
        // Quatro tábuas por quadrado, com emendas desencontradas.
        const tabua = L / 4;
        for (let i = 0; i < 4; i++) {
          ctx.fillStyle = rgb(t.corPiso, (ruido(qx, qy * 4 + i) - 0.5) * 26);
          ctx.fillRect(x, y + i * tabua, L, tabua);
          ctx.strokeStyle = rgb(t.corJunta);
          ctx.lineWidth = Math.max(1, L / 40);
          ctx.beginPath();
          ctx.moveTo(x, y + i * tabua + 0.5);
          ctx.lineTo(x + L, y + i * tabua + 0.5);
          const emenda = x + (ruido(qx, qy * 4 + i, 2) * 0.8 + 0.1) * L;
          ctx.moveTo(emenda, y + i * tabua);
          ctx.lineTo(emenda, y + (i + 1) * tabua);
          ctx.stroke();
          // Veios.
          ctx.strokeStyle = 'rgba(0,0,0,0.12)';
          ctx.beginPath();
          const vy = y + i * tabua + tabua * (0.3 + ruido(qx, qy, i + 20) * 0.4);
          ctx.moveTo(x, vy);
          ctx.lineTo(x + L, vy + (ruido(qx, qy, i + 30) - 0.5) * tabua * 0.4);
          ctx.stroke();
        }
      } else {
        // Terra: sem juntas, com pedriscos.
        ctx.fillStyle = rgb(t.corPiso, (ruido(qx, qy) - 0.5) * 12);
        ctx.fillRect(x, y, L, L);
        for (let k = 0; k < 10; k++) {
          ctx.fillStyle = rgb(t.corJunta, (ruido(qx, qy, k + 40) - 0.5) * 30);
          const r = L * (0.02 + ruido(qx, qy, k + 50) * 0.05);
          ctx.beginPath();
          ctx.arc(x + ruido(qx, qy, k + 60) * L, y + ruido(qx, qy, k + 70) * L, r, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
    }
  ctx.restore();
  desenharPocos(ctx, m, L);
  return canvas;
}

/** Cores de cada poço: fundo, meio e brilho. */
const CORES_DO_POCO: Record<TipoPoco, [string, string, string]> = {
  lava: ['#7a1a00', '#e8500a', '#ffc040'],
  agua: ['#0a2a4a', '#1f5f9a', '#7fc6ff'],
  abismo: ['#000000', '#08080a', '#2a2a30'],
};

/**
 * Poços (lava, água, abismo) por cima do piso: o fundo na cor do tipo, manchas e veios estáveis, e uma borda
 * escura do lado de dentro, onde o poço encosta no chão, para parecer fundo.
 */
function desenharPocos(ctx: CanvasRenderingContext2D, m: Mapa, L: number): void {
  if (!m.pocos) return;
  const tipos = pocosPorCelula(m);
  const { r, colunas, linhas } = celulasDoPiso(m);
  const c = L / r;
  const tipoEm = (x: number, y: number): TipoPoco | null =>
    x < 0 || y < 0 || x >= colunas || y >= linhas ? null : (tipos[y * colunas + x] ?? null);
  for (let cy = 0; cy < linhas; cy++)
    for (let cx = 0; cx < colunas; cx++) {
      const t = tipoEm(cx, cy);
      if (!t) continue;
      const [fundo, meio, brilho] = CORES_DO_POCO[t];
      const x = cx * c;
      const y = cy * c;
      ctx.fillStyle = meio;
      ctx.fillRect(x, y, c, c);
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = k % 2 ? brilho : fundo;
        ctx.globalAlpha = 0.25 + ruido(cx, cy, k + 80) * 0.3;
        ctx.beginPath();
        ctx.arc(
          x + ruido(cx, cy, k + 81) * c,
          y + ruido(cx, cy, k + 82) * c,
          c * (0.12 + ruido(cx, cy, k + 83) * 0.25),
          0,
          2 * Math.PI,
        );
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // Borda: sombra do lado de dentro de cada lado que encosta em chão (ou rocha).
      const sombra = Math.max(2, c * 0.22);
      ctx.fillStyle = fundo;
      ctx.globalAlpha = 0.8;
      if (tipoEm(cx, cy - 1) !== t) ctx.fillRect(x, y, c, sombra);
      if (tipoEm(cx, cy + 1) !== t) ctx.fillRect(x, y + c - sombra, c, sombra);
      if (tipoEm(cx - 1, cy) !== t) ctx.fillRect(x, y, sombra, c);
      if (tipoEm(cx + 1, cy) !== t) ctx.fillRect(x + c - sombra, y, sombra, c);
      ctx.globalAlpha = 1;
    }
}
