/**
 * Piso desenhado (etapa 3a): num mapa sem imagem, o mestre pinta os quadrados que são chão. O piso fica no mapa
 * como um mapa de bits, um bit por célula, codificado em base64 (`Mapa.pisoDesenhado`). A célula é o quadrado,
 * ou meio quadrado quando `Mapa.resolucaoPiso` é 2 (projetos de IA). A aparência vem do tema; trocar o tema não
 * mexe no piso.
 */
import { novaParede } from './edicao';
import { CELULAS_POR_QUADRADO } from './leitura/piso';
import { paredesDaMascara } from './leitura/paredes';
import { TIPOS_DE_POCO, type Mapa, type Ponto, type TipoPoco } from './tipos';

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

/** Células por lado de quadrado (1 ou 2). */
export function resolucaoDoPiso(m: Mapa): 1 | 2 {
  return m.resolucaoPiso === 2 ? 2 : 1;
}

/** Colunas e linhas de células do piso desenhado. */
export function celulasDoPiso(m: Mapa): { r: 1 | 2; colunas: number; linhas: number } {
  const r = resolucaoDoPiso(m);
  return { r, colunas: m.largura * r, linhas: m.altura * r };
}

/** Um valor por célula (1 = piso), linha a linha, `colunas` × `linhas` (ver `celulasDoPiso`). */
export function lerPisoDesenhado(m: Mapa): Uint8Array {
  const { colunas, linhas } = celulasDoPiso(m);
  return decodificar(m.pisoDesenhado, colunas * linhas);
}

/**
 * Células de poço do tipo (1 = poço), na grade do piso desenhado. Só conta onde também há piso: apagar o piso
 * apaga o poço junto.
 */
export function lerPoco(m: Mapa, tipo: TipoPoco): Uint8Array {
  const { colunas, linhas } = celulasDoPiso(m);
  const bits = decodificar(m.pocos?.[tipo], colunas * linhas);
  if (!m.pocos?.[tipo]) return bits;
  const piso = lerPisoDesenhado(m);
  for (let i = 0; i < bits.length; i++) if (!piso[i]) bits[i] = 0;
  return bits;
}

/** Mapa com as células de poço do tipo trocadas (o tipo sem nenhuma célula sai do mapa). */
export function comPoco(m: Mapa, tipo: TipoPoco, bits: Uint8Array): Mapa {
  const pocos = { ...(m.pocos ?? {}) };
  if (bits.some((v) => v)) pocos[tipo] = codificar(bits);
  else delete pocos[tipo];
  const r: Mapa = { ...m, pocos };
  if (!Object.keys(pocos).length) delete r.pocos;
  return r;
}

/** Tipo de poço de cada célula (ou `null`), na grade do piso desenhado. */
export function pocosPorCelula(m: Mapa): (TipoPoco | null)[] {
  const { colunas, linhas } = celulasDoPiso(m);
  const r: (TipoPoco | null)[] = new Array<TipoPoco | null>(colunas * linhas).fill(null);
  for (const tipo of TIPOS_DE_POCO) {
    if (!m.pocos?.[tipo]) continue;
    const bits = lerPoco(m, tipo);
    for (let i = 0; i < bits.length; i++) if (bits[i]) r[i] = tipo;
  }
  return r;
}

/** Quantos quadrados de poço o mapa tem, por tipo. */
export function contarPocos(m: Mapa): Partial<Record<TipoPoco, number>> {
  const r: Partial<Record<TipoPoco, number>> = {};
  const res = resolucaoDoPiso(m);
  for (const tipo of TIPOS_DE_POCO) {
    if (!m.pocos?.[tipo]) continue;
    let n = 0;
    for (const v of lerPoco(m, tipo)) n += v;
    if (n) r[tipo] = n / (res * res);
  }
  return r;
}

/** O ponto (em quadrados) cai numa célula de piso. */
export function pisoNoPonto(m: Mapa, bits: Uint8Array, x: number, y: number): boolean {
  const { r, colunas, linhas } = celulasDoPiso(m);
  const cx = Math.floor(x * r);
  const cy = Math.floor(y * r);
  return cx >= 0 && cy >= 0 && cx < colunas && cy < linhas && bits[cy * colunas + cx] === 1;
}

export function comPisoDesenhado(m: Mapa, bits: Uint8Array): Mapa {
  return { ...m, pisoDesenhado: codificar(bits) };
}

/** Quantos quadrados de piso o mapa tem (meio quadrado conta 0,25 por célula, na resolução 2). */
export function contarPiso(m: Mapa): number {
  let n = 0;
  for (const v of lerPisoDesenhado(m)) n += v;
  const r = resolucaoDoPiso(m);
  return n / (r * r);
}

/** Pinta (ou apaga) as células cujo centro cai no retângulo de cantos `a` e `b`, em quadrados. */
export function pintarRetangulo(m: Mapa, a: Ponto, b: Ponto, piso: boolean): Mapa {
  const bits = lerPisoDesenhado(m);
  const { r, colunas, linhas } = celulasDoPiso(m);
  const x0 = Math.max(0, Math.round(Math.min(a[0], b[0]) * r));
  const x1 = Math.min(colunas, Math.round(Math.max(a[0], b[0]) * r));
  const y0 = Math.max(0, Math.round(Math.min(a[1], b[1]) * r));
  const y1 = Math.min(linhas, Math.round(Math.max(a[1], b[1]) * r));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) bits[y * colunas + x] = piso ? 1 : 0;
  return comPisoDesenhado(m, bits);
}

/** Pinta (ou apaga) os quadrados a até `raio` quadrados do ponto (ao menos o quadrado sob ele). */
export function pintarDisco(m: Mapa, x: number, y: number, raio: number, piso: boolean): Mapa {
  const bits = lerPisoDesenhado(m);
  const { r, colunas, linhas } = celulasDoPiso(m);
  const [cx, cy, cr] = [x * r, y * r, raio * r];
  for (let qy = Math.floor(cy - cr); qy <= Math.floor(cy + cr); qy++)
    for (let qx = Math.floor(cx - cr); qx <= Math.floor(cx + cr); qx++) {
      if (qx < 0 || qy < 0 || qx >= colunas || qy >= linhas) continue;
      const dentro =
        (qx === Math.floor(cx) && qy === Math.floor(cy)) ||
        Math.hypot(qx + 0.5 - cx, qy + 0.5 - cy) <= cr;
      if (dentro) bits[qy * colunas + qx] = piso ? 1 : 0;
    }
  return comPisoDesenhado(m, bits);
}

/** Muda o tamanho de um mapa em branco, mantendo o piso já pintado no canto de cima à esquerda. */
export function redimensionarEmBranco(m: Mapa, largura: number, altura: number): Mapa {
  const l = Math.max(1, Math.min(LADO_MAXIMO_EM_BRANCO, Math.round(largura)));
  const a = Math.max(1, Math.min(LADO_MAXIMO_EM_BRANCO, Math.round(altura)));
  const antigo = lerPisoDesenhado(m);
  const { r, colunas, linhas } = celulasDoPiso(m);
  const recortar = (bits: Uint8Array): Uint8Array => {
    const novo = new Uint8Array(l * r * a * r);
    for (let y = 0; y < Math.min(a * r, linhas); y++)
      for (let x = 0; x < Math.min(l * r, colunas); x++)
        novo[y * l * r + x] = bits[y * colunas + x] ?? 0;
    return novo;
  };
  let novo = comPisoDesenhado({ ...m, largura: l, altura: a }, recortar(antigo));
  for (const tipo of TIPOS_DE_POCO)
    if (m.pocos?.[tipo]) novo = comPoco(novo, tipo, recortar(lerPoco(m, tipo)));
  return novo;
}

/** Paredes pela borda do piso desenhado (as mesmas regras da leitura de imagens). */
export function paredesDoPisoDesenhado(m: Mapa): [Ponto, Ponto][] {
  const k = CELULAS_POR_QUADRADO;
  const bits = lerPisoDesenhado(m);
  const { r, colunas: cc } = celulasDoPiso(m);
  const colunas = m.largura * k;
  const mascara = new Uint8Array(colunas * m.altura * k);
  for (let y = 0; y < m.altura * k; y++)
    for (let x = 0; x < colunas; x++)
      mascara[y * colunas + x] = bits[Math.floor((y * r) / k) * cc + Math.floor((x * r) / k)] ?? 0;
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
  const piso = (x: number, y: number): boolean => pisoNoPonto(m, bits, x, y);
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
