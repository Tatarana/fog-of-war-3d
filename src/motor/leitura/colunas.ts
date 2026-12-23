/**
 * Leitura de imagens: colunas e estátuas redondas.
 *
 * Em mapas desenhados, colunas e estátuas são discos com um contorno escuro. Sem tratamento, a separação de
 * piso e parede as toma por pedaços de parede: o contorno da sala entorta até elas e as pontas viram portas
 * falsas. Aqui elas são achadas na imagem pelo contorno redondo, viram peças Coluna e a área delas volta a ser
 * piso na máscara, antes de as paredes serem traçadas.
 *
 * O teste de disco: em cada direção a partir do centro, a borda é onde o brilho mais sobe (escuro dentro, claro
 * fora). Estátuas (disco escuro) e colunas claras (com contorno escuro) têm essa borda à mesma distância em
 * quase toda a volta, com degrau forte até nas direções mais fracas; pedras de parede, entulho e cantos de
 * rocha, não. Calibrado num mapa real com 39 colunas e estátuas: acha cerca de 3 em 4, com poucos falsos; o
 * mestre confere as sugestões.
 */
import { CELULAS_POR_QUADRADO } from './piso';

/** Coluna achada, em quadrados. */
export interface ColunaAchada {
  x: number;
  y: number;
  diametro: number;
}

/** Brilho da imagem em grade alinhada ao grid: `pxPorQuadrado` pixels por quadrado, começando em (`x0`, `y0`). */
export interface Brilho {
  lum: Uint8Array;
  largura: number;
  altura: number;
  pxPorQuadrado: number;
  x0: number;
  y0: number;
}

/** Raios procurados, em quadrados: colunas e estátuas costumam ter de 0,5 a 1,1 quadrado de diâmetro. */
export const RAIO_MINIMO = 0.25;
export const RAIO_MAXIMO = 0.56;
/** Fração mínima da volta com a borda (escuro dentro, claro fora) bem marcada e no raio certo. */
export const VOLTA_MINIMA = 0.72;
/** Degrau de brilho que conta como borda numa direção (0–255). */
const DEGRAU_DA_BORDA = 40;
/** Mesmo nas direções mais fracas (15% piores), a borda tem de ter este degrau: pedras e entulho não têm. */
export const DEGRAU_MINIMO = 60;
/** Quanto a distância da borda pode variar em volta (em pixels a 16 px por quadrado): é um círculo. */
const DESVIO_MAXIMO = 0.9;
/** Direções testadas em volta de cada centro. */
const DIRECOES = 32;

const COS = Array.from({ length: DIRECOES }, (_, i) => Math.cos((i / DIRECOES) * 2 * Math.PI));
const SEN = Array.from({ length: DIRECOES }, (_, i) => Math.sin((i / DIRECOES) * 2 * Math.PI));

/** Brilho (0–255) de uma imagem RGBA; pixel transparente fica 0. */
export function brilhoDeRGBA(
  rgba: ArrayLike<number>,
  largura: number,
  altura: number,
  pxPorQuadrado: number,
  x0: number,
  y0: number,
): Brilho {
  const lum = new Uint8Array(largura * altura);
  for (let i = 0; i < largura * altura; i++) {
    if ((rgba[i * 4 + 3] ?? 0) < 128) continue;
    lum[i] = Math.round(
      0.299 * (rgba[i * 4] ?? 0) + 0.587 * (rgba[i * 4 + 1] ?? 0) + 0.114 * (rgba[i * 4 + 2] ?? 0),
    );
  }
  return { lum, largura, altura, pxPorQuadrado, x0, y0 };
}

/** Brilho com interpolação bilinear; fora da imagem, o pixel mais perto da borda. */
function amostra(b: Brilho, x: number, y: number): number {
  const { lum, largura, altura } = b;
  const xc = Math.min(largura - 1.001, Math.max(0, x));
  const yc = Math.min(altura - 1.001, Math.max(0, y));
  const xi = Math.floor(xc);
  const yi = Math.floor(yc);
  const fx = xc - xi;
  const fy = yc - yi;
  const i = yi * largura + xi;
  const a = lum[i] ?? 0;
  const c = lum[i + 1] ?? 0;
  const d = lum[i + largura] ?? 0;
  const e = lum[i + largura + 1] ?? 0;
  return (a * (1 - fx) + c * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
}

const percentil = (v: number[], p: number): number => {
  const o = [...v].sort((a, b) => a - b);
  return o[Math.min(o.length - 1, Math.floor(p * o.length))] ?? 0;
};

/**
 * Nota de um centro candidato (em pixels da grade de brilho). Em cada direção acha a distância em que o brilho
 * mais sobe (escuro dentro, claro fora): num disco, essa distância é quase a mesma em toda a volta e o degrau é
 * forte em todas as direções. Devolve o raio da borda e a nota, ou `null` se não parece um disco.
 */
export function notaDoCentro(
  b: Brilho,
  x: number,
  y: number,
): { raio: number; nota: number; claroFora: number } | null {
  const L = b.pxPorQuadrado;
  const rMin = Math.max(3, Math.round(RAIO_MINIMO * L));
  const rMax = Math.max(rMin + 2, Math.round(RAIO_MAXIMO * L));
  const f = 1.5 * (L / 16);
  const degrauEm = (i: number): number => {
    let g = -Infinity;
    for (let t = rMin; t <= rMax; t++)
      g = Math.max(
        g,
        amostra(b, x + COS[i]! * (t + f), y + SEN[i]! * (t + f)) -
          amostra(b, x + COS[i]! * (t - f), y + SEN[i]! * (t - f)),
      );
    return g;
  };
  // Triagem rápida em 8 direções: quase tudo que não é disco sai aqui.
  let fortes = 0;
  for (let i = 0; i < DIRECOES; i += DIRECOES / 8) if (degrauEm(i) > DEGRAU_DA_BORDA) fortes++;
  if (fortes < 6) return null;
  const raios: number[] = [];
  const degraus: number[] = [];
  for (let i = 0; i < DIRECOES; i++) {
    const c = COS[i]!;
    const s = SEN[i]!;
    let melhorT = rMin;
    let melhorG = -Infinity;
    for (let t = rMin; t <= rMax; t++) {
      const g =
        amostra(b, x + c * (t + f), y + s * (t + f)) - amostra(b, x + c * (t - f), y + s * (t - f));
      if (g > melhorG) {
        melhorG = g;
        melhorT = t;
      }
    }
    raios.push(melhorT);
    degraus.push(melhorG);
  }
  const fracos = percentil(degraus, 0.15);
  if (fracos < DEGRAU_MINIMO) return null;
  const bons = raios.filter((t, i) => degraus[i]! > DEGRAU_DA_BORDA && t > rMin && t < rMax);
  const volta = bons.length / DIRECOES;
  if (volta < VOLTA_MINIMA) return null;
  const mediana = percentil(bons, 0.5);
  const desvio = bons.reduce((s, t) => s + Math.abs(t - mediana), 0) / bons.length;
  if (desvio > DESVIO_MAXIMO * (L / 16)) return null;
  // Claro fora: o brilho típico logo depois da borda (para comparar com o piso).
  const fora: number[] = [];
  for (let i = 0; i < DIRECOES; i++)
    for (const d of [3, 5, 7])
      fora.push(
        amostra(b, x + COS[i]! * (mediana + (d * L) / 16), y + SEN[i]! * (mediana + (d * L) / 16)),
      );
  return { raio: mediana, nota: volta * fracos, claroFora: percentil(fora, 0.75) };
}

/**
 * Colunas na imagem, perto do piso da máscara (a coluna fica dentro de uma sala, solta ou encostada na parede).
 * `mascara` tem `CELULAS_POR_QUADRADO` células por quadrado, com a célula (0, 0) no quadrado (`b.x0`, `b.y0`).
 */
export function acharColunasNaImagem(
  b: Brilho,
  mascara: Uint8Array,
  colunas: number,
  linhas: number,
): ColunaAchada[] {
  const { largura, altura, pxPorQuadrado: L, lum } = b;
  const k = CELULAS_POR_QUADRADO;
  const piso = (cx: number, cy: number): boolean =>
    cx >= 0 && cy >= 0 && cx < colunas && cy < linhas && mascara[cy * colunas + cx] === 1;
  // Brilho típico do piso: a coluna fica sobre piso claro como ele.
  const tons: number[] = [];
  for (let y = 0; y < altura; y += 2)
    for (let x = 0; x < largura; x += 2)
      if (piso(Math.floor((x / L) * k), Math.floor((y / L) * k)))
        tons.push(lum[y * largura + x] ?? 0);
  if (!tons.length) return [];
  const tomDoPiso = percentil(tons, 0.5);
  const margem = Math.ceil(RAIO_MAXIMO * L + 8 * (L / 16));
  const passo = Math.max(1, Math.round(L / 16));
  const achados: { x: number; y: number; raio: number; nota: number }[] = [];
  for (let y = margem; y < altura - margem; y += passo)
    for (let x = margem; x < largura - margem; x += passo) {
      const cx = Math.floor((x / L) * k);
      const cy = Math.floor((y / L) * k);
      let pertoDoPiso = false;
      for (let dy = -2; dy <= 2 && !pertoDoPiso; dy++)
        for (let dx = -2; dx <= 2 && !pertoDoPiso; dx++)
          if (piso(cx + dx, cy + dy)) pertoDoPiso = true;
      if (!pertoDoPiso) continue;
      const n = notaDoCentro(b, x, y);
      if (!n || n.claroFora < tomDoPiso * 0.8) continue;
      achados.push({ x, y, raio: n.raio, nota: n.nota });
    }
  // Supressão: de candidatos a menos de 0,4 quadrado um do outro, fica o de nota maior.
  achados.sort((p, q) => q.nota - p.nota);
  const ficam: typeof achados = [];
  for (const a of achados)
    if (ficam.every((f) => Math.hypot(f.x - a.x, f.y - a.y) > 0.4 * L)) ficam.push(a);
  return ficam.map((a) => ({
    x: Math.round((b.x0 + a.x / L) * 100) / 100,
    y: Math.round((b.y0 + a.y / L) * 100) / 100,
    diametro: Math.round(((2 * a.raio) / L) * 20) / 20,
  }));
}

/**
 * Devolve a máscara com a área das colunas como piso (para as paredes não contornarem a coluna). Só as células
 * cujo centro cai dentro do disco da coluna (com um pouco de folga) mudam.
 */
export function tirarColunasDaMascara(
  mascara: Uint8Array,
  colunas: number,
  linhas: number,
  x0: number,
  y0: number,
  achadas: readonly ColunaAchada[],
): Uint8Array {
  const k = CELULAS_POR_QUADRADO;
  const nova = mascara.slice();
  for (const c of achadas) {
    const raio = c.diametro / 2 + 0.6 / k;
    const cx0 = Math.max(0, Math.floor((c.x - raio - x0) * k));
    const cx1 = Math.min(colunas - 1, Math.floor((c.x + raio - x0) * k));
    const cy0 = Math.max(0, Math.floor((c.y - raio - y0) * k));
    const cy1 = Math.min(linhas - 1, Math.floor((c.y + raio - y0) * k));
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const px = x0 + (cx + 0.5) / k;
        const py = y0 + (cy + 0.5) / k;
        if (Math.hypot(px - c.x, py - c.y) <= raio) nova[cy * colunas + cx] = 1;
      }
  }
  return nova;
}
