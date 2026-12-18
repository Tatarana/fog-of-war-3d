/**
 * Teste obrigatório do filtro antivazamento (docs/arquitetura.md §4): um mapa com segredos espalhados gera
 * pacotes em várias situações, e o teste falha se qualquer segredo aparecer.
 */
import { describe, expect, it } from 'vitest';
import {
  adicionarMiniatura,
  adicionarParedes,
  bloqueadoresDoMapa,
  caixaDescoberta,
  criarMapa,
  distanciaAoSegmento,
  filtrarParaJogadores,
  idOpaco,
  inserirPorta,
  juntarTrechos,
  novaMiniatura,
  poligonoDeVisao,
  pontoNoPoligono,
  segmentosDoRetangulo,
  trechosDescobertos,
  atualizarPorta,
  type Mapa,
  type Miniatura,
  type Ponto,
} from '../../src/motor';
import type { CenaJogadores } from '../../src/shared/protocolo';

/**
 * Masmorra com segredos (fictícia):
 * - Salão A (0..10 × 0..8), onde estão os jogadores.
 * - Câmara secreta B (10..16 × 2..6), atrás de uma porta secreta na parede leste de A, com um lich e uma luz.
 * - Cripta C (0..10 × 8..14), atrás de uma porta trancada na parede sul de A, com um dragão.
 * - Um goblin visível no salão A.
 */
function masmorra(): { mapa: Mapa; secreta: string; trancada: string } {
  let m = criarMapa('Masmorra com segredos');
  m = adicionarParedes(m, [
    ...segmentosDoRetangulo([0, 0], [10, 8]),
    ...segmentosDoRetangulo([0, 8], [10, 14]).filter(([a, b]) => !(a[1] === 8 && b[1] === 8)),
    [
      [10, 2],
      [16, 2],
    ],
    [
      [16, 2],
      [16, 6],
    ],
    [
      [16, 6],
      [10, 6],
    ],
  ]);
  const leste = m.paredes.find((p) => p.a[0] === 10 && p.b[0] === 10 && p.a[1] < 8)!;
  const s = inserirPorta(m, leste.id, { x: 10, y: 3.5 })!;
  m = atualizarPorta(s.mapa, s.portaId, { secreta: true });
  const sul = m.paredes.find((p) => p.a[1] === 8 && p.b[1] === 8)!;
  const t = inserirPorta(m, sul.id, { x: 5, y: 8 }, 'ferro')!;
  m = atualizarPorta(t.mapa, t.portaId, { trancada: true });

  const add = (lado: Miniatura['lado'], nome: string, x: number, y: number): void => {
    m = adicionarMiniatura(m, { ...novaMiniatura(m, lado, { x, y }), nome });
  };
  add('jogador', 'Aria', 3.5, 4.5);
  add('jogador', 'Brom', 4.5, 3.5);
  add('criatura', 'Goblin batedor', 7.5, 5.5);
  add('criatura', 'Lich Ancião', 13.5, 4.5);
  add('criatura', 'Dragão Vermelho', 5.5, 11.5);
  m = {
    ...m,
    luzes: [
      {
        id: 'luz-secreta',
        x: 13.5,
        y: 3.5,
        altura: 1,
        alcance: 3,
        cor: '#ff00aa',
        acesa: true,
        andar: 0,
      },
    ],
  };
  return { mapa: m, secreta: s.portaId, trancada: t.portaId };
}

/** "Descoberto" calculado como no navegador: dentro da visão dos jogadores, com a margem do traço. */
function descobertoPor(m: Mapa): (x: number, y: number) => boolean {
  const segs = bloqueadoresDoMapa(m);
  const polys = m.miniaturas
    .filter((t) => t.lado === 'jogador')
    .map((t) => poligonoDeVisao(t.x, t.y, 30, segs));
  return (x, y) =>
    polys.some((poly) => {
      if (pontoNoPoligono({ x, y }, poly)) return true;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i] as Ponto;
        const b = poly[(i + 1) % poly.length] as Ponto;
        if (distanciaAoSegmento({ x, y }, a, b) < 0.12) return true;
      }
      return false;
    });
}

function pacote(m: Mapa): CenaJogadores {
  const descoberto = descobertoPor(m);
  return filtrarParaJogadores({
    mapa: m,
    descoberto,
    escondida: (t) => !t.sempreVisivel && !descoberto(t.x, t.y),
    escuridaoAtiva: false,
    corte: 'rebaixadas',
    sal: 'sessao-de-teste',
  });
}

/** Todos os pontos (x, y) que aparecem no pacote. */
function pontos(c: CenaJogadores): (readonly [number, number])[] {
  return [
    ...c.paredes.flatMap((p) => [p.a, p.b]),
    ...c.portas.flatMap((p) => [p.a, p.b]),
    ...c.miniaturas.map((t) => [t.x, t.y] as [number, number]),
    ...c.luzes.map((l) => [l.x, l.y] as [number, number]),
  ];
}

/** Segredos que nunca podem sair enquanto a câmara e a cripta não forem descobertas. */
function conferirSegredos(
  m: Mapa,
  c: CenaJogadores,
  cofres: { semB: boolean; semC: boolean },
): void {
  const json = JSON.stringify(c);
  // Nada de nomes de criatura, campos internos ou identificadores originais.
  for (const proibido of [
    'Lich',
    'Dragão',
    'Goblin',
    'secreta',
    'trancada',
    'sangueFrio',
    '#ff00aa',
  ])
    expect(json).not.toContain(proibido);
  for (const el of [...m.paredes, ...m.portas, ...m.miniaturas, ...m.luzes])
    expect(json).not.toContain(el.id);
  // Nada do tamanho do mapa.
  for (const chave of ['largura', 'piso', 'Masmorra']) expect(json).not.toContain(chave);
  for (const [x, y] of pontos(c)) {
    if (cofres.semB) expect(x).toBeLessThanOrEqual(10.25);
    if (cofres.semC) expect(y).toBeLessThanOrEqual(8.25);
  }
  if (cofres.semB) expect(c.luzes).toEqual([]);
}

describe('filtro antivazamento', () => {
  it('situação 1: portas fechadas; só o salão A sai', () => {
    const { mapa } = masmorra();
    const c = pacote(mapa);
    conferirSegredos(mapa, c, { semB: true, semC: true });
    // Jogadores com nome; o goblin, visível, sem nome; lich e dragão, de fora.
    expect(c.miniaturas.map((t) => t.nome)).toEqual(['Aria', 'Brom', null]);
    // Só a porta trancada aparece, como porta comum fechada.
    expect(c.portas).toHaveLength(1);
    expect(c.portas[0]).toMatchObject({ tipo: 'ferro', aberta: false });
  });

  it('a porta secreta fechada não deixa emenda na parede leste', () => {
    const { mapa } = masmorra();
    const leste = pacote(mapa).paredes.filter((p) => p.a[0] === 10 && p.b[0] === 10);
    const cobreAPorta = leste.some(
      (p) => Math.min(p.a[1], p.b[1]) < 3 && Math.max(p.a[1], p.b[1]) > 4,
    );
    expect(cobreAPorta).toBe(true);
    // Nenhum trecho começa ou termina na porta secreta (y = 3 ou y = 4).
    for (const p of leste) for (const y of [p.a[1], p.b[1]]) expect([3, 4]).not.toContain(y);
  });

  it('situação 2: a porta trancada é aberta; a cripta aparece, a câmara secreta não', () => {
    const { mapa, trancada } = masmorra();
    const m = atualizarPorta(mapa, trancada, { aberta: true });
    const c = pacote(m);
    conferirSegredos(m, c, { semB: true, semC: false });
    expect(c.miniaturas).toHaveLength(4); // 2 jogadores, goblin e dragão (sem nome)
    expect(c.miniaturas.filter((t) => t.lado === 'criatura').every((t) => t.nome === null)).toBe(
      true,
    );
  });

  it('situação 3: o jogador encosta na porta secreta fechada e nada vaza', () => {
    const { mapa } = masmorra();
    const aria = mapa.miniaturas.find((t) => t.nome === 'Aria')!;
    const m = {
      ...mapa,
      miniaturas: mapa.miniaturas.map((t) => (t.id === aria.id ? { ...t, x: 9.7, y: 3.5 } : t)),
    };
    conferirSegredos(m, pacote(m), { semB: true, semC: true });
  });

  it('situação 4: o mestre revela e abre a porta secreta; aí a câmara aparece', () => {
    const { mapa, secreta } = masmorra();
    const m = atualizarPorta(mapa, secreta, { secreta: false, aberta: true });
    const c = pacote(m);
    expect(pontos(c).some(([x]) => x > 12)).toBe(true);
    expect(c.luzes).toHaveLength(1);
    expect(JSON.stringify(c)).not.toContain('Lich');
  });

  it('identificadores mudam com o sal da sessão e não repetem os originais', () => {
    expect(idOpaco('a', 'x')).not.toBe(idOpaco('b', 'x'));
    expect(idOpaco('a', 'x')).toBe(idOpaco('a', 'x'));
  });
});

describe('peças do filtro', () => {
  it('trechos: só as partes descobertas, sem passar das pontas', () => {
    // Amostras no meio de cada passo de 0,25: 1,375 é a última antes de 1,6; 3,375, a primeira depois de 3,2.
    const t = trechosDescobertos([0, 0], [4, 0], (x) => x < 1.6 || x > 3.2);
    expect(t).toEqual([
      [
        [0, 0],
        [1.5, 0],
      ],
      [
        [3.25, 0],
        [4, 0],
      ],
    ]);
    expect(trechosDescobertos([0, 0], [4, 0], () => false)).toEqual([]);
  });

  it('juntar trechos alinhados e encostados, em qualquer orientação', () => {
    const j = juntarTrechos([
      { a: [0, 0], b: [2, 0], altura: 2 },
      { a: [3, 0], b: [2, 0], altura: 2 },
      { a: [3, 0], b: [3, 2], altura: 2 },
    ]);
    expect(j).toHaveLength(2);
    expect(j[0]).toMatchObject({ a: [0, 0], b: [3, 0] });
  });

  it('caixa descoberta da máscara', () => {
    const w = 6;
    const h = 4;
    const alfa = new Uint8Array(w * h).fill(255);
    alfa[1 * w + 2] = 0;
    alfa[2 * w + 4] = 10;
    expect(caixaDescoberta((i) => alfa[i] ?? 255, w, h)).toEqual({ u0: 2, v0: 1, u1: 5, v1: 3 });
    expect(caixaDescoberta(() => 255, w, h)).toBeNull();
  });
});
