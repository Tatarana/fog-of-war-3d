/**
 * Piso desenhado (etapa 3a): num mapa sem imagem, o mestre pinta os quadrados que são chão. O piso fica no mapa
 * como um mapa de bits, um bit por quadrado, codificado em base64 (`Mapa.pisoDesenhado`). A aparência vem do
 * tema; trocar o tema não mexe no piso.
 */
import { novaParede } from './edicao';
import { CELULAS_POR_QUADRADO } from './leitura/piso';
import { paredesDaMascara } from './leitura/paredes';
import type { Mapa, Ponto } from './tipos';

/** Maior lado aceito para um mapa em branco, em quadrados. */
export const LADO_MAXIMO_EM_BRANCO = 200;

function decodificar(texto: string | undefined, n: number): Uint8Array {
  const bits = new Uint8Array(n);
  if (!texto) return bits;
  const bin = atob(texto);
  for (let i = 0; i < n; i++) {
    const byte = bin.charCodeAt(i >> 3);
    if (byte & (1 << (i & 7))) bits[i] = 1;
  }
  return bits;
}

function codificar(bits: Uint8Array): string {
  const bytes = new Uint8Array(Math.ceil(bits.length / 8));
  for (let i = 0; i < bits.length; i++)
    if (bits[i]) bytes[i >> 3] = (bytes[i >> 3] ?? 0) | (1 << (i & 7));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Um valor por quadrado (1 = piso), linha a linha, `largura` × `altura`. */
export function lerPisoDesenhado(m: Mapa): Uint8Array {
  return decodificar(m.pisoDesenhado, m.largura * m.altura);
}

export function comPisoDesenhado(m: Mapa, bits: Uint8Array): Mapa {
  return { ...m, pisoDesenhado: codificar(bits) };
}

/** Quantos quadrados de piso o mapa tem. */
export function contarPiso(m: Mapa): number {
  let n = 0;
  for (const v of lerPisoDesenhado(m)) n += v;
  return n;
}

/** Pinta (ou apaga) os quadrados cujo centro cai no retângulo de cantos `a` e `b`, em quadrados. */
export function pintarRetangulo(m: Mapa, a: Ponto, b: Ponto, piso: boolean): Mapa {
  const bits = lerPisoDesenhado(m);
  const x0 = Math.max(0, Math.round(Math.min(a[0], b[0])));
  const x1 = Math.min(m.largura, Math.round(Math.max(a[0], b[0])));
  const y0 = Math.max(0, Math.round(Math.min(a[1], b[1])));
  const y1 = Math.min(m.altura, Math.round(Math.max(a[1], b[1])));
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) bits[y * m.largura + x] = piso ? 1 : 0;
  return comPisoDesenhado(m, bits);
}

/** Pinta (ou apaga) os quadrados a até `raio` quadrados do ponto (ao menos o quadrado sob ele). */
export function pintarDisco(m: Mapa, x: number, y: number, raio: number, piso: boolean): Mapa {
  const bits = lerPisoDesenhado(m);
  for (let qy = Math.floor(y - raio); qy <= Math.floor(y + raio); qy++)
    for (let qx = Math.floor(x - raio); qx <= Math.floor(x + raio); qx++) {
      if (qx < 0 || qy < 0 || qx >= m.largura || qy >= m.altura) continue;
      const dentro =
        (qx === Math.floor(x) && qy === Math.floor(y)) ||
        Math.hypot(qx + 0.5 - x, qy + 0.5 - y) <= raio;
      if (dentro) bits[qy * m.largura + qx] = piso ? 1 : 0;
    }
  return comPisoDesenhado(m, bits);
}

/** Muda o tamanho de um mapa em branco, mantendo o piso já pintado no canto de cima à esquerda. */
export function redimensionarEmBranco(m: Mapa, largura: number, altura: number): Mapa {
  const l = Math.max(1, Math.min(LADO_MAXIMO_EM_BRANCO, Math.round(largura)));
  const a = Math.max(1, Math.min(LADO_MAXIMO_EM_BRANCO, Math.round(altura)));
  const antigo = lerPisoDesenhado(m);
  const novo = new Uint8Array(l * a);
  for (let y = 0; y < Math.min(a, m.altura); y++)
    for (let x = 0; x < Math.min(l, m.largura); x++)
      novo[y * l + x] = antigo[y * m.largura + x] ?? 0;
  return comPisoDesenhado({ ...m, largura: l, altura: a }, novo);
}

/** Paredes pela borda do piso desenhado (as mesmas regras da leitura de imagens). */
export function paredesDoPisoDesenhado(m: Mapa): [Ponto, Ponto][] {
  const k = CELULAS_POR_QUADRADO;
  const bits = lerPisoDesenhado(m);
  const colunas = m.largura * k;
  const mascara = new Uint8Array(colunas * m.altura * k);
  for (let y = 0; y < m.altura * k; y++)
    for (let x = 0; x < colunas; x++)
      mascara[y * colunas + x] = bits[Math.floor(y / k) * m.largura + Math.floor(x / k)] ?? 0;
  return paredesDaMascara(mascara, colunas, m.altura * k, 0, 0);
}

/** Passo de amostragem ao recortar paredes que ficaram no meio do piso, em quadrados. */
const PASSO_DO_RECORTE = 0.125;

/**
 * Levanta as paredes do piso desenhado: tira os trechos de parede que ficaram no meio do piso (chão dos dois
 * lados, como onde um corredor novo entra numa sala) e acrescenta as paredes da borda.
 */
export function levantarParedes(m: Mapa): Mapa {
  const bits = lerPisoDesenhado(m);
  const piso = (x: number, y: number): boolean => {
    const qx = Math.floor(x);
    const qy = Math.floor(y);
    return qx >= 0 && qy >= 0 && qx < m.largura && qy < m.altura && bits[qy * m.largura + qx] === 1;
  };
  const paredes: Mapa['paredes'] = [];
  for (const w of m.paredes) {
    const dx = w.b[0] - w.a[0];
    const dy = w.b[1] - w.a[1];
    const comp = Math.hypot(dx, dy);
    if (!comp) continue;
    // Normal unitária: amostra um pouco de cada lado da parede.
    const nx = (-dy / comp) * 0.25;
    const ny = (dx / comp) * 0.25;
    const passos = Math.max(1, Math.ceil(comp / PASSO_DO_RECORTE));
    let inicio: number | null = null;
    const pedacos: [number, number][] = [];
    for (let i = 0; i < passos; i++) {
      const t = (i + 0.5) / passos;
      const x = w.a[0] + dx * t;
      const y = w.a[1] + dy * t;
      const noMeio = piso(x + nx, y + ny) && piso(x - nx, y - ny);
      if (!noMeio && inicio === null) inicio = i / passos;
      if (noMeio && inicio !== null) {
        pedacos.push([inicio, i / passos]);
        inicio = null;
      }
    }
    if (inicio !== null) pedacos.push([inicio, 1]);
    for (const [t0, t1] of pedacos) {
      if ((t1 - t0) * comp < 0.05) continue;
      const a: Ponto = [w.a[0] + dx * t0, w.a[1] + dy * t0];
      const b: Ponto = [w.a[0] + dx * t1, w.a[1] + dy * t1];
      const inteira = t0 === 0 && t1 === 1;
      paredes.push(inteira ? w : novaParede(a, b, w));
    }
  }
  const semMeio: Mapa = { ...m, paredes };
  // Acrescenta as paredes da borda que ainda não existem.
  const existe = (a: Ponto, b: Ponto): boolean =>
    semMeio.paredes.some((w) => {
      const igual = (p: Ponto, q: Ponto): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3;
      return (igual(w.a, a) && igual(w.b, b)) || (igual(w.a, b) && igual(w.b, a));
    });
  const novas = paredesDoPisoDesenhado(semMeio).filter(([a, b]) => !existe(a, b));
  return { ...semMeio, paredes: [...semMeio.paredes, ...novas.map(([a, b]) => novaParede(a, b))] };
}
