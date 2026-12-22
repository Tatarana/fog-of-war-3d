import { describe, expect, it } from 'vitest';
import {
  EXEMPLO_AREAS,
  EXEMPLO_PORTAS,
  ErroDePlanta,
  aplicarOperacoes,
  atualizarParede,
  contarPiso,
  criarMapa,
  descreverPlanta,
  lerPisoDesenhado,
  pisoEmTexto,
  problemasDaPlanta,
  regioesDoPiso,
  type Mapa,
  type OperacaoPlanta,
} from '../../src/motor';
import { ALTURA_EXEMPLO, LARGURA_EXEMPLO, arestas, avaliar, gabaritoDoExemplo } from './gabarito';

const vazio = (largura = 12, altura = 10): Mapa => ({
  ...criarMapa('t'),
  largura,
  altura,
  pisoDesenhado: '',
});

const op = (m: Mapa, ...ops: OperacaoPlanta[]): Mapa => aplicarOperacoes(m, ops).mapa;
const arestasDasParedes = (m: Mapa): Set<string> =>
  new Set(m.paredes.flatMap((w) => arestas(w.a, w.b)));

describe('planta do projeto de IA', () => {
  it('piso levanta as paredes da borda, automáticas', () => {
    const m = op(vazio(), { op: 'piso', de: [2, 2], ate: [6, 5] });
    expect(lerPisoDesenhado(m).reduce((s, v) => s + v, 0)).toBe(12);
    expect(arestasDasParedes(m).size).toBe(14);
    expect(m.paredes.every((w) => w.auto)).toBe(true);
  });

  it('áreas encostadas ficam sem parede entre elas até a parede avulsa; a porta abre o vão', () => {
    let m = op(
      vazio(),
      { op: 'piso', de: [1, 1], ate: [5, 5] },
      { op: 'piso', de: [5, 2], ate: [9, 4] },
    );
    expect(arestasDasParedes(m).has('v5,2')).toBe(false);
    m = op(m, { op: 'parede', de: [5, 1], ate: [5, 5] }, { op: 'porta', de: [5, 2], ate: [5, 3] });
    const p = arestasDasParedes(m);
    expect(p.has('v5,2')).toBe(false);
    expect(p.has('v5,3')).toBe(true);
    expect(m.portas).toHaveLength(1);
    expect(problemasDaPlanta(m)).toEqual([]);
    expect(regioesDoPiso(m)).toHaveLength(2);
  });

  it('mudar o piso refaz só as paredes automáticas em volta e mantém a parede que o mestre mexeu', () => {
    let m = op(vazio(), { op: 'piso', de: [1, 1], ate: [6, 6] });
    // O mestre mexe numa parede automática: ela deixa de ser automática.
    const w = m.paredes.find((q) => q.a[0] === q.b[0] && q.a[0] === 1)!;
    m = atualizarParede(m, w.id, { altura: 3 });
    expect(m.paredes.find((q) => q.id === w.id)?.auto).toBeUndefined();
    // O agente aumenta a sala para a direita: a parede da direita anda; a do mestre fica.
    m = op(m, { op: 'piso', de: [6, 1], ate: [8, 6] });
    const p = arestasDasParedes(m);
    expect(p.has('v6,1')).toBe(false);
    expect(p.has('v8,1')).toBe(true);
    expect(m.paredes.some((q) => q.id === w.id && q.altura === 3)).toBe(true);
  });

  it('operações valem todas ou nenhuma, com erro claro', () => {
    const m = vazio();
    expect(() =>
      aplicarOperacoes(m, [
        { op: 'piso', de: [1, 1], ate: [3, 3] },
        { op: 'porta', de: [1.5, 1], ate: [2, 1] },
      ]),
    ).toThrow(ErroDePlanta);
    try {
      aplicarOperacoes(m, [{ op: 'piso', de: [1, 1], ate: [30, 3] }]);
    } catch (e) {
      expect(String(e)).toMatch(/Operação 1.*fora do mapa/);
    }
  });

  it('a masmorra de exemplo cabe exata em operações e passa no gabarito', () => {
    let m = vazio(LARGURA_EXEMPLO, ALTURA_EXEMPLO);
    const ops: OperacaoPlanta[] = EXEMPLO_AREAS.map(([x, y, w, h]) => ({
      op: 'piso',
      de: [x, y],
      ate: [x + w, y + h],
    }));
    // Contornos das áreas que se encostam viram paredes avulsas.
    for (const [x, y, w, h] of EXEMPLO_AREAS)
      for (const s of [
        [
          [x, y],
          [x + w, y],
        ],
        [
          [x, y + h],
          [x + w, y + h],
        ],
        [
          [x, y],
          [x, y + h],
        ],
        [
          [x + w, y],
          [x + w, y + h],
        ],
      ] as const)
        ops.push({ op: 'parede', de: [s[0][0], s[0][1]], ate: [s[1][0], s[1][1]] });
    for (const [x, y, vertical] of EXEMPLO_PORTAS)
      ops.push(
        vertical
          ? { op: 'porta', de: [x, y - 0.5], ate: [x, y + 0.5] }
          : { op: 'porta', de: [x - 0.5, y], ate: [x + 0.5, y] },
      );
    m = op(m, ...ops);
    const a = avaliar(m, gabaritoDoExemplo());
    expect(a.passou).toBe(true);
    expect(a.paredesFaltando).toEqual([]);
    expect(a.paredesSobrando).toEqual([]);
    expect(problemasDaPlanta(m)).toEqual([]);
    expect(descreverPlanta(m)).toContain('Portas: 8');
  });
});

describe('tamanho do projeto', () => {
  it('ignora a sobra de borda que é só erro de medida do grid', async () => {
    const { tamanhoDoProjeto } = await import('../../src/motor');
    const ref = (lado: number, ox: number, oy: number) => ({
      chave: '',
      larguraPx: 1365,
      alturaPx: 1070,
      alinhamento: { pxPorQuadrado: lado, origemX: ox, origemY: oy },
    });
    expect(tamanhoDoProjeto(ref(48, 21, 14))).toEqual({ largura: 28, altura: 22 });
    expect(tamanhoDoProjeto(ref(47.98, 21.57, 14.33))).toEqual({ largura: 28, altura: 22 });
    // Meio quadrado de sobra é mapa de verdade.
    expect(tamanhoDoProjeto(ref(48, 21, 14 - 24))).toEqual({ largura: 28, altura: 23 });
  });
});

describe('projeto com meio quadrado (resolução 2)', () => {
  const meio = (largura = 12, altura = 10): Mapa => ({
    ...vazio(largura, altura),
    resolucaoPiso: 2,
  });

  it('aceita meias linhas: piso, paredes da borda e porta ficam no meio do quadrado', () => {
    let m = op(meio(), { op: 'piso', de: [1.5, 1], ate: [5, 4.5] });
    expect(m.resolucaoPiso).toBe(2);
    expect(contarPiso(m)).toBeCloseTo(3.5 * 3.5);
    const xs = new Set(m.paredes.flatMap((w) => [w.a[0], w.b[0]]));
    expect(xs.has(1.5)).toBe(true);
    expect(m.paredes.every((w) => w.auto)).toBe(true);
    m = op(
      m,
      { op: 'piso', de: [5, 2], ate: [8.5, 3] },
      { op: 'parede', de: [5, 1], ate: [5, 4.5] },
    );
    m = op(m, { op: 'porta', de: [5, 2], ate: [5, 3], tipo: 'grade' });
    expect(m.portas[0]!.a).toEqual([5, 2]);
    expect(problemasDaPlanta(m)).toEqual([]);
    expect(regioesDoPiso(m)).toHaveLength(2);
    expect(regioesDoPiso(m)[0]!.x0).toBe(1.5);
    expect(descreverPlanta(m)).toContain('MEIO quadrado');
    expect(pisoEmTexto(m)).toContain(' 4,5 ');
  });

  it('recusa um ponto fora das meias linhas e diz como usar', () => {
    expect(() => op(meio(), { op: 'piso', de: [1.25, 1], ate: [3, 3] })).toThrow(/meias linhas/);
    expect(() => op(vazio(), { op: 'piso', de: [1.5, 1], ate: [3, 3] })).toThrow(/inteiros/);
  });

  it('a parede que o mestre mexeu continua quando o agente aumenta a sala', () => {
    let m = op(meio(), { op: 'piso', de: [1, 1], ate: [4.5, 4] });
    const w = m.paredes.find((q) => q.a[0] === 1 && q.b[0] === 1)!;
    m = atualizarParede(m, w.id, { altura: 3 });
    m = op(m, { op: 'piso', de: [4.5, 1], ate: [6, 4] });
    expect(m.paredes.some((q) => q.id === w.id && q.altura === 3)).toBe(true);
    expect(m.paredes.some((q) => q.a[0] === 4.5 && q.b[0] === 4.5)).toBe(false);
    expect(m.paredes.some((q) => q.a[0] === 6 && q.b[0] === 6)).toBe(true);
  });
});
