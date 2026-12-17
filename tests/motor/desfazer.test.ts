import { describe, expect, it } from 'vitest';
import { Historico } from '../../src/motor';

describe('Historico', () => {
  it('desfaz e refaz na ordem certa', () => {
    const h = new Historico<number[]>();
    let estado = [1];
    h.registrar(estado);
    estado = [1, 2];
    h.registrar(estado);
    estado = [1, 2, 3];

    estado = h.desfazer(estado) ?? estado;
    expect(estado).toEqual([1, 2]);
    estado = h.desfazer(estado) ?? estado;
    expect(estado).toEqual([1]);
    expect(h.desfazer(estado)).toBeUndefined();

    estado = h.refazer(estado) ?? estado;
    expect(estado).toEqual([1, 2]);
    estado = h.refazer(estado) ?? estado;
    expect(estado).toEqual([1, 2, 3]);
    expect(h.refazer(estado)).toBeUndefined();
  });

  it('uma alteração nova apaga o que havia para refazer', () => {
    const h = new Historico<string>();
    h.registrar('a');
    const desfeito = h.desfazer('b');
    expect(desfeito).toBe('a');
    expect(h.podeRefazer).toBe(true);
    h.registrar('a');
    expect(h.podeRefazer).toBe(false);
  });

  it('descarta o passo mais antigo depois do limite', () => {
    const h = new Historico<number>(3);
    for (let i = 1; i <= 5; i++) h.registrar(i);
    expect(h.desfazer(6)).toBe(5);
    expect(h.desfazer(5)).toBe(4);
    expect(h.desfazer(4)).toBe(3);
    expect(h.desfazer(3)).toBeUndefined();
  });

  it('guarda cópias independentes do estado', () => {
    const h = new Historico<{ v: number[] }>();
    const estado = { v: [1] };
    h.registrar(estado);
    estado.v.push(2);
    expect(h.desfazer(estado)).toEqual({ v: [1] });
  });
});
