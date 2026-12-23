import { describe, expect, it } from 'vitest';
import {
  ErroDePlanta,
  aplicarOperacoes,
  contarPocos,
  criarMapa,
  descreverPlanta,
  lerPoco,
  pisoEmTexto,
  redimensionarEmBranco,
  bloqueadoresDoMapa,
  type Mapa,
  type OperacaoPlanta,
} from '../../src/motor';
import { arestas } from './gabarito';

const vazio = (largura = 12, altura = 10, r?: 2): Mapa => ({
  ...criarMapa('t'),
  largura,
  altura,
  pisoDesenhado: '',
  ...(r ? { resolucaoPiso: r } : {}),
});
const op = (m: Mapa, ...ops: OperacaoPlanta[]): Mapa => aplicarOperacoes(m, ops).mapa;
const arestasDasParedes = (m: Mapa): Set<string> =>
  new Set(m.paredes.flatMap((w) => arestas(w.a, w.b)));

describe('poços no projeto de IA', () => {
  it('poço é piso sem parede entre ele e o chão em volta', () => {
    const so = op(vazio(), { op: 'piso', de: [1, 1], ate: [9, 8] });
    const m = op(so, { op: 'poco', de: [3, 3], ate: [6, 6], tipo: 'lava' });
    // As paredes são as mesmas da sala sem o poço: nada em volta da lava.
    expect(arestasDasParedes(m)).toEqual(arestasDasParedes(so));
    expect(contarPocos(m)).toEqual({ lava: 9 });
    expect(pisoEmTexto(m)).toContain('~~~');
  });

  it('poço encostado na rocha ganha a parede da borda, como o piso', () => {
    const m = op(vazio(), { op: 'poco', de: [2, 2], ate: [4, 4], tipo: 'agua' });
    expect(arestasDasParedes(m).size).toBe(8);
    expect(contarPocos(m)).toEqual({ agua: 4 });
  });

  it('piso por cima tira o poço; vazio também, e o poço não volta quando o piso volta', () => {
    let m = op(vazio(), { op: 'poco', de: [1, 1], ate: [5, 5] });
    expect(contarPocos(m)).toEqual({ lava: 16 });
    m = op(m, { op: 'piso', de: [1, 1], ate: [3, 5] });
    expect(contarPocos(m)).toEqual({ lava: 8 });
    m = op(m, { op: 'vazio', de: [3, 1], ate: [5, 5] });
    m = op(m, { op: 'piso', de: [3, 1], ate: [5, 5] });
    expect(contarPocos(m)).toEqual({});
    expect(m.pocos).toBeUndefined();
  });

  it('um tipo de poço tira o outro do mesmo lugar e funciona com meio quadrado', () => {
    let m = op(vazio(8, 8, 2), { op: 'poco', de: [1, 1], ate: [3, 3], tipo: 'lava' });
    m = op(m, { op: 'poco', de: [2.5, 1], ate: [3, 3], tipo: 'abismo' });
    expect(contarPocos(m)).toEqual({ lava: 3, abismo: 1 });
  });

  it('o mapa em branco redimensionado mantém o poço', () => {
    const m = redimensionarEmBranco(op(vazio(), { op: 'poco', de: [1, 1], ate: [3, 3] }), 6, 6);
    expect(lerPoco(m, 'lava').reduce((s, v) => s + v, 0)).toBe(4);
  });

  it('tipo de poço desconhecido é recusado sem mudar nada', () => {
    expect(() =>
      aplicarOperacoes(vazio(), [{ op: 'poco', de: [1, 1], ate: [2, 2], tipo: 'gelo' } as never]),
    ).toThrow(ErroDePlanta);
  });
});

describe('colunas no projeto de IA', () => {
  it('coluna vira peça cilíndrica no centro dado, que bloqueia a visão; apagar tira', () => {
    let m = op(vazio(), { op: 'piso', de: [1, 1], ate: [9, 8] });
    m = op(m, { op: 'coluna', em: [4.5, 4.5], diametro: 0.9 });
    expect(m.pecas).toHaveLength(1);
    const p = m.pecas[0]!;
    expect([p.modelo, p.x, p.y, p.largura, p.profundidade, p.bloqueiaVisao]).toEqual([
      'coluna',
      4.5,
      4.5,
      0.9,
      0.9,
      true,
    ]);
    // O piso continua inteiro por baixo e não nasce parede em volta.
    expect(descreverPlanta(m)).toContain(`${p.id}: em [4.5, 4.5], diâmetro 0.9`);
    expect(bloqueadoresDoMapa(m).some((s) => s.oid === p.id)).toBe(true);
    m = op(m, { op: 'apagar', id: p.id });
    expect(m.pecas).toHaveLength(0);
  });

  it('diâmetro padrão; fora do mapa e diâmetro absurdo são recusados', () => {
    const m = op(vazio(), { op: 'coluna', em: [2.5, 2.5] });
    expect(m.pecas[0]?.largura).toBe(0.8);
    expect(() => aplicarOperacoes(vazio(), [{ op: 'coluna', em: [20, 2] }])).toThrow(
      /fora do mapa/,
    );
    expect(() => aplicarOperacoes(vazio(), [{ op: 'coluna', em: [2, 2], diametro: 9 }])).toThrow(
      /Diâmetro/,
    );
  });
});
