import { describe, expect, it } from 'vitest';
import {
  adicionarParedes,
  contarPiso,
  levantarParedes,
  segmentosDoRetangulo,
  criarMapa,
  lerPisoDesenhado,
  paredesDoPisoDesenhado,
  pintarDisco,
  pintarRetangulo,
  redimensionarEmBranco,
  temaDoMapa,
} from '../../src/motor';

const branco = () => ({ ...criarMapa('t'), largura: 12, altura: 10 });

describe('piso desenhado', () => {
  it('pinta e apaga um retângulo de quadrados', () => {
    let m = pintarRetangulo(branco(), [2, 3], [6, 5], true);
    expect(contarPiso(m)).toBe(8);
    m = pintarRetangulo(m, [2, 3], [3, 5], false);
    expect(contarPiso(m)).toBe(6);
    expect(lerPisoDesenhado(m)[3 * 12 + 2]).toBe(0);
    expect(lerPisoDesenhado(m)[3 * 12 + 3]).toBe(1);
  });

  it('o pincel pinta ao menos o quadrado sob o cursor e não sai do mapa', () => {
    expect(contarPiso(pintarDisco(branco(), 4.5, 4.5, 0.2, true))).toBe(1);
    expect(contarPiso(pintarDisco(branco(), 0.2, 0.2, 1.5, true))).toBeGreaterThan(1);
  });

  it('sobrevive a codificar e decodificar (mapa com tamanho que não é múltiplo de 8)', () => {
    const m = pintarRetangulo({ ...criarMapa('t'), largura: 13, altura: 7 }, [0, 0], [13, 7], true);
    expect(contarPiso(m)).toBe(91);
  });

  it('redimensionar mantém o piso no canto de cima à esquerda', () => {
    const m = redimensionarEmBranco(pintarRetangulo(branco(), [1, 1], [3, 3], true), 5, 4);
    expect([m.largura, m.altura]).toEqual([5, 4]);
    expect(contarPiso(m)).toBe(4);
  });

  it('a borda do piso vira as paredes de uma sala', () => {
    const p = paredesDoPisoDesenhado(pintarRetangulo(branco(), [2, 2], [7, 6], true));
    expect(p).toHaveLength(4);
  });

  it('levantar paredes abre a passagem onde um corredor entra numa sala feita com a ferramenta Sala', () => {
    let m = { ...criarMapa('t'), largura: 30, altura: 12 };
    // Duas salas com paredes e piso, e um corredor pintado entre elas.
    m = adicionarParedes(m, [
      ...segmentosDoRetangulo([2, 2], [9, 8]),
      ...segmentosDoRetangulo([16, 2], [25, 9]),
    ]);
    m = pintarRetangulo(m, [2, 2], [9, 8], true);
    m = pintarRetangulo(m, [16, 2], [25, 9], true);
    m = pintarRetangulo(m, [9, 4], [16, 6], true);
    const r = levantarParedes(m);
    const cruza = (x: number, y: number): boolean =>
      r.paredes.some(
        (w) =>
          Math.min(w.a[0], w.b[0]) <= x + 1e-9 &&
          x <= Math.max(w.a[0], w.b[0]) + 1e-9 &&
          Math.min(w.a[1], w.b[1]) <= y + 1e-9 &&
          y <= Math.max(w.a[1], w.b[1]) + 1e-9,
      );
    // A passagem (x = 9 e x = 16, entre y 4 e 6) ficou aberta; o resto das salas continua fechado.
    expect(cruza(9, 5)).toBe(false);
    expect(cruza(16, 5)).toBe(false);
    expect(cruza(9, 3)).toBe(true);
    expect(cruza(16, 8)).toBe(true);
    // O corredor ganhou as paredes de cima e de baixo.
    expect(cruza(12, 4)).toBe(true);
    expect(cruza(12, 6)).toBe(true);
  });

  it('tema desconhecido cai no padrão', () => {
    expect(temaDoMapa('nao-existe').id).toBe('masmorra');
  });
});
