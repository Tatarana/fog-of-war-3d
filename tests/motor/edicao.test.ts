import { describe, expect, it } from 'vitest';
import {
  adicionarParedes,
  ajustarPonto,
  alternarPorta,
  bloqueadoresDoMapa,
  criarMapa,
  dividirParede,
  elementoMaisProximo,
  inserirPorta,
  juntarNoPonto,
  moverPontas,
  pontaMaisProxima,
  realinhar,
  segmentosDaSequencia,
  segmentosDoRetangulo,
  trocarPortaPorParede,
  vaoDaPorta,
  type Mapa,
  type Ponto,
} from '../../src/motor';

const vazio = (): Mapa => criarMapa('Teste');
const sala = (): Mapa => adicionarParedes(vazio(), segmentosDoRetangulo([0, 0], [6, 4]));

describe('traçar', () => {
  it('a sala retangular vira quatro paredes fechadas', () => {
    const m = sala();
    expect(m.paredes).toHaveLength(4);
    expect(m.paredes.map((p) => [p.a, p.b])).toEqual([
      [
        [0, 0],
        [6, 0],
      ],
      [
        [6, 0],
        [6, 4],
      ],
      [
        [6, 4],
        [0, 4],
      ],
      [
        [0, 4],
        [0, 0],
      ],
    ]);
  });

  it('sala sem largura ou altura não cria nada', () => {
    expect(segmentosDoRetangulo([1, 1], [1, 5])).toEqual([]);
  });

  it('sequência aberta e fechada', () => {
    const pts: Ponto[] = [
      [0, 0],
      [2, 0],
      [2, 2],
    ];
    expect(segmentosDaSequencia(pts)).toHaveLength(2);
    expect(segmentosDaSequencia(pts, true)).toHaveLength(3);
  });

  it('ignora parede curta demais e parede repetida, mesmo invertida', () => {
    let m = adicionarParedes(vazio(), [
      [
        [0, 0],
        [0, 0.01],
      ],
    ]);
    expect(m.paredes).toHaveLength(0);
    m = adicionarParedes(sala(), [
      [
        [6, 0],
        [0, 0],
      ],
    ]);
    expect(m.paredes).toHaveLength(4);
  });

  it('não altera o mapa original', () => {
    const m = vazio();
    adicionarParedes(m, segmentosDoRetangulo([0, 0], [2, 2]));
    expect(m.paredes).toHaveLength(0);
  });

  it('paredes podem ser diagonais', () => {
    const m = adicionarParedes(vazio(), [
      [
        [0, 0],
        [3, 4],
      ],
    ]);
    expect(m.paredes[0]?.b).toEqual([3, 4]);
  });
});

describe('ímã', () => {
  it('gruda numa ponta existente antes do grid', () => {
    const m = adicionarParedes(vazio(), [
      [
        [0.3, 0.3],
        [5, 0.3],
      ],
    ]);
    expect(ajustarPonto(m, { x: 0.4, y: 0.4 }, { grid: true, raio: 0.3 })).toEqual({
      ponto: [0.3, 0.3],
      tipo: 'ponta',
    });
  });

  it('sem ponta perto, gruda no cruzamento do grid', () => {
    expect(ajustarPonto(vazio(), { x: 2.4, y: 3.6 }, { grid: true, raio: 0.3 })).toEqual({
      ponto: [2, 4],
      tipo: 'grid',
    });
  });

  it('com o ímã do grid desligado, fica livre', () => {
    expect(ajustarPonto(vazio(), { x: 2.4, y: 3.6 }, { grid: false, raio: 0.3 }).tipo).toBe(
      'livre',
    );
  });
});

describe('mover pontas', () => {
  it('mover um canto leva as duas paredes que se encontram nele', () => {
    const m = sala();
    const canto = pontaMaisProxima(m, { x: 6.1, y: 0.1 }, 0.5);
    expect(canto?.refs).toHaveLength(2);
    const r = moverPontas(m, canto?.refs ?? [], [7, -1]);
    expect(r.paredes.filter((p) => p.a[0] === 7 || p.b[0] === 7)).toHaveLength(2);
  });

  it('parede que fica sem comprimento é removida', () => {
    const m = sala();
    const canto = pontaMaisProxima(m, { x: 6, y: 0 }, 0.5);
    const r = moverPontas(m, canto?.refs ?? [], [6, 4]);
    expect(r.paredes).toHaveLength(3);
  });
});

describe('dividir e juntar', () => {
  it('divide no ponto clicado e junta de volta', () => {
    const m = sala();
    const id = m.paredes[0]?.id ?? '';
    const dividido = dividirParede(m, id, { x: 2, y: 0.2 });
    expect(dividido.paredes).toHaveLength(5);
    const junto = juntarNoPonto(dividido, [2, 0]);
    expect(junto?.paredes).toHaveLength(4);
    const longa = junto?.paredes.find((p) => p.a[1] === 0 && p.b[1] === 0);
    expect([longa?.a, longa?.b]).toEqual([
      [0, 0],
      [6, 0],
    ]);
  });

  it('não divide numa das pontas', () => {
    const m = sala();
    expect(dividirParede(m, m.paredes[0]?.id ?? '', { x: 0, y: 0 })).toBe(m);
  });

  it('não junta paredes que fazem curva', () => {
    expect(juntarNoPonto(sala(), [6, 0])).toBeNull();
  });
});

describe('portas', () => {
  it('o vão fica centrado no meio quadrado mais próximo e inteiro dentro da parede', () => {
    const w = { a: [0, 0] as Ponto, b: [6, 0] as Ponto };
    expect(vaoDaPorta(w, { x: 2.6, y: 0 })).toEqual([
      [2, 0],
      [3, 0],
    ]);
    expect(vaoDaPorta(w, { x: 0.1, y: 0 })).toEqual([
      [0, 0],
      [1, 0],
    ]);
    expect(vaoDaPorta({ a: [0, 0], b: [0.8, 0] }, { x: 0.4, y: 0 })).toEqual([
      [0, 0],
      [0.8, 0],
    ]);
  });

  it('inserir corta a parede e deixa o vão para a porta', () => {
    const m = sala();
    const r = inserirPorta(m, m.paredes[0]?.id ?? '', { x: 2.6, y: 0 });
    expect(r?.mapa.paredes).toHaveLength(5);
    expect(r?.mapa.portas).toHaveLength(1);
    expect(r?.mapa.portas[0]).toMatchObject({ a: [2, 0], b: [3, 0], aberta: false });
  });

  it('porta fechada bloqueia a visão; aberta, grade e janela, não', () => {
    const m = sala();
    const r = inserirPorta(m, m.paredes[0]?.id ?? '', { x: 2.6, y: 0 });
    if (!r) throw new Error('porta não inserida');
    expect(bloqueadoresDoMapa(r.mapa)).toHaveLength(6);
    expect(bloqueadoresDoMapa(alternarPorta(r.mapa, r.portaId))).toHaveLength(5);
    const janela = inserirPorta(m, m.paredes[0]?.id ?? '', { x: 2.6, y: 0 }, 'janela');
    expect(janela && bloqueadoresDoMapa(janela.mapa)).toHaveLength(5);
  });

  it('a seleção prefere a porta à parede embaixo dela', () => {
    const m = sala();
    const r = inserirPorta(m, m.paredes[0]?.id ?? '', { x: 2.6, y: 0 });
    expect(r && elementoMaisProximo(r.mapa, { x: 2.5, y: 0.1 }, 0.3)?.tipo).toBe('porta');
  });

  it('trocar a porta por parede devolve a parede inteira', () => {
    const m = sala();
    const r = inserirPorta(m, m.paredes[0]?.id ?? '', { x: 2.6, y: 0 });
    if (!r) throw new Error('porta não inserida');
    const de = trocarPortaPorParede(r.mapa, r.portaId);
    expect(de.portas).toHaveLength(0);
    expect(de.paredes).toHaveLength(4);
  });
});

describe('realinhar', () => {
  it('o traçado acompanha a imagem quando o grid muda', () => {
    const base = criarMapa('Com imagem', {
      chave: 'x',
      larguraPx: 1000,
      alturaPx: 800,
      alinhamento: { pxPorQuadrado: 50, origemX: 0, origemY: 0 },
    });
    const m = adicionarParedes(base, [
      [
        [2, 2],
        [4, 2],
      ],
    ]);
    // As pontas estão nos pixels (100, 100) e (200, 100). Com quadrados de 25 px e origem em (50, 50),
    // esses pixels viram (2, 2) e (6, 2).
    const r = realinhar(m, { pxPorQuadrado: 25, origemX: 50, origemY: 50 });
    expect(r.paredes[0]?.a).toEqual([2, 2]);
    expect(r.paredes[0]?.b).toEqual([6, 2]);
  });
});
