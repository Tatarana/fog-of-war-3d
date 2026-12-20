import { describe, expect, it } from 'vitest';
import {
  CATALOGO,
  ESCALA_MAXIMA,
  adicionarPeca,
  apagarPeca,
  atualizarPeca,
  bloqueadoresDoMapa,
  contornoDaPeca,
  criarMapa,
  duplicarPeca,
  encaixarNoGrid,
  filtrarParaJogadores,
  girarPeca,
  linhaBloqueada,
  medidasDaPeca,
  modeloDaPeca,
  novaPeca,
  pecaEm,
  realinhar,
} from '../../src/motor';

const mapa = () => ({ ...criarMapa('t'), largura: 20, altura: 20 });

describe('peças', () => {
  it('o catálogo tem ids únicos e medidas positivas', () => {
    const ids = new Set(CATALOGO.map((m) => m.id));
    expect(ids.size).toBe(CATALOGO.length);
    for (const m of CATALOGO) expect(m.largura * m.profundidade * m.altura).toBeGreaterThan(0);
    expect(modeloDaPeca('futuro').nome).toBe('futuro');
  });

  it('coloca, gira, escala, duplica e apaga', () => {
    const p = novaPeca('mesa', { x: 5, y: 5 });
    let m = adicionarPeca(mapa(), p);
    expect(m.pecas).toHaveLength(1);
    m = girarPeca(m, p.id, 90);
    m = girarPeca(m, p.id, 300);
    expect(m.pecas[0]!.giro).toBe(30);
    m = atualizarPeca(m, p.id, { escala: 99 });
    expect(m.pecas[0]!.escala).toBe(ESCALA_MAXIMA);
    const d = duplicarPeca(m, p.id)!;
    expect(d.mapa.pecas).toHaveLength(2);
    expect(d.mapa.pecas[1]!.id).not.toBe(p.id);
    expect(apagarPeca(d.mapa, p.id).pecas.map((q) => q.id)).toEqual([d.pecaId]);
  });

  it('o contorno acompanha o giro e a escala', () => {
    const p = { ...novaPeca('mesa', { x: 5, y: 5 }), giro: 90, escala: 2 };
    const c = contornoDaPeca(p);
    const xs = c.map((q) => q[0]);
    const ys = c.map((q) => q[1]);
    // Mesa de 2 × 1, dobrada e deitada: 2 de largura e 4 de profundidade.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(4);
    expect(medidasDaPeca(p).altura).toBeCloseTo(1.2);
  });

  it('acha a peça sob o cursor, a de cima primeiro', () => {
    const a = novaPeca('mesa', { x: 5, y: 5 });
    const b = novaPeca('bau', { x: 5.5, y: 5 });
    const m = adicionarPeca(adicionarPeca(mapa(), a), b);
    expect(pecaEm(m, { x: 5.6, y: 5 })?.id).toBe(b.id);
    expect(pecaEm(m, { x: 4.2, y: 5 })?.id).toBe(a.id);
    expect(pecaEm(m, { x: 8, y: 8 })).toBeNull();
    expect(pecaEm(m, { x: 4.5, y: 5.6 }, 0.2)?.id).toBe(a.id);
  });

  it('encaixa no grid pelo bloco de quadrados que ocupa', () => {
    expect(encaixarNoGrid({ modelo: 'mesa', escala: 1, giro: 0 }, { x: 5.3, y: 5.2 })).toEqual({
      x: 5,
      y: 5.5,
    });
    expect(encaixarNoGrid({ modelo: 'mesa', escala: 1, giro: 90 }, { x: 5.3, y: 5.2 })).toEqual({
      x: 5.5,
      y: 5,
    });
    expect(encaixarNoGrid({ modelo: 'bau', escala: 1, giro: 0 }, { x: 5.9, y: 2.1 })).toEqual({
      x: 5.5,
      y: 2.5,
    });
  });

  it('só as peças marcadas bloqueiam a visão', () => {
    const estante = novaPeca('estante', { x: 5, y: 5 });
    const mesa = novaPeca('mesa', { x: 10, y: 5 });
    const m = adicionarPeca(adicionarPeca(mapa(), estante), mesa);
    const segs = bloqueadoresDoMapa(m);
    expect(linhaBloqueada(5, 3, 5, 7, segs)).toBe(true);
    expect(linhaBloqueada(10, 3, 10, 7, segs)).toBe(false);
    const solta = atualizarPeca(m, estante.id, { bloqueiaVisao: false });
    expect(linhaBloqueada(5, 3, 5, 7, bloqueadoresDoMapa(solta))).toBe(false);
  });

  it('os jogadores só recebem peças descobertas, sem o id original', () => {
    const vista = novaPeca('bau', { x: 2.5, y: 2.5 });
    const escondida = novaPeca('bau', { x: 15.5, y: 15.5 });
    const m = adicionarPeca(adicionarPeca(mapa(), vista), escondida);
    const cena = filtrarParaJogadores({
      mapa: m,
      descoberto: (x, y) => x < 10 && y < 10,
      escondida: () => false,
      escuridaoAtiva: false,
      corte: 'rebaixadas',
      sal: 's',
    });
    expect(cena.pecas).toHaveLength(1);
    expect(cena.pecas![0]).toMatchObject({ modelo: 'bau', x: 2.5, y: 2.5 });
    expect(cena.pecas![0]!.id).not.toBe(vista.id);
    expect(Object.keys(cena.pecas![0]!)).not.toContain('bloqueiaVisao');
  });

  it('acompanha a imagem quando o grid é realinhado', () => {
    const base = criarMapa('t', {
      chave: 'k',
      larguraPx: 1000,
      alturaPx: 1000,
      alinhamento: { pxPorQuadrado: 50, origemX: 0, origemY: 0 },
    });
    const m = adicionarPeca(base, novaPeca('bau', { x: 2, y: 2 }));
    const r = realinhar(m, { pxPorQuadrado: 100, origemX: 0, origemY: 0 });
    expect(r.pecas[0]).toMatchObject({ x: 1, y: 1 });
  });
});
