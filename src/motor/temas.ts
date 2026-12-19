/**
 * Temas (etapa 3b): a aparência do piso desenhado e das paredes. O mapa guarda só o nome do tema; trocar de
 * tema não mexe em nada do que foi traçado.
 */

export interface Tema {
  id: string;
  nome: string;
  /** Estilo do piso desenhado. */
  piso: 'lajes' | 'tabuas' | 'terra';
  /** Cor base do piso (RGB 0–255). */
  corPiso: [number, number, number];
  /** Cor das juntas ou frestas do piso. */
  corJunta: [number, number, number];
  /** Cor do que não é piso (rocha, vazio). */
  corFundo: [number, number, number];
  /** Cor das paredes em 3D (hexadecimal). */
  corParede: number;
  /** Cor do topo das paredes em 3D. */
  corTopo: number;
}

export const TEMAS: readonly Tema[] = [
  {
    id: 'masmorra',
    nome: 'Masmorra de pedra',
    piso: 'lajes',
    corPiso: [128, 122, 112],
    corJunta: [70, 66, 60],
    corFundo: [26, 25, 30],
    corParede: 0x6b6672,
    corTopo: 0x8a8590,
  },
  {
    id: 'taverna',
    nome: 'Taverna de madeira',
    piso: 'tabuas',
    corPiso: [132, 92, 56],
    corJunta: [64, 42, 24],
    corFundo: [30, 24, 20],
    corParede: 0x8c6b4a,
    corTopo: 0xa88560,
  },
  {
    id: 'caverna',
    nome: 'Caverna',
    piso: 'terra',
    corPiso: [112, 96, 74],
    corJunta: [80, 68, 52],
    corFundo: [20, 18, 16],
    corParede: 0x5a4c3e,
    corTopo: 0x77654f,
  },
];

/** O tema do mapa; nomes desconhecidos caem no primeiro. */
export function temaDoMapa(id: string): Tema {
  return TEMAS.find((t) => t.id === id) ?? (TEMAS[0] as Tema);
}
