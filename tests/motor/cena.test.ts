/** Portado de `fog-of-war-cloud/tests/motor/cena.test.ts`, com medidas em quadrados e o formato novo. */
import { describe, expect, it } from 'vitest';
import {
  ALCANCE_TOCHA,
  OPCOES_PADRAO,
  adicionarMiniatura,
  alcanceDaLinhaDeVisao,
  escondidaDosJogadores,
  escuridaoAtiva,
  fontesDeLuz,
  infravisaoVe,
  novaMiniatura,
  pontosDoTrajeto,
  type Amostras,
  type Mapa,
  type Miniatura,
} from '../../src/motor';
import { cripta } from './cenas';

/** Amostras fixas: tudo aberto/coberto e tudo claro/escuro. */
const amostras = (cobertura: number, escuridao: number): Amostras => ({
  cobertura: () => cobertura,
  escuridao: () => escuridao,
});

function com(
  m: Mapa,
  lado: Miniatura['lado'],
  x: number,
  y: number,
  extra: Partial<Miniatura> = {},
): Mapa {
  return adicionarMiniatura(m, { ...novaMiniatura(m, lado, { x, y }), ...extra });
}

describe('luz', () => {
  it('fontes: tochas das miniaturas e luzes acesas (apagadas não contam)', () => {
    let m = com(cripta(), 'jogador', 1, 1, { tocha: true });
    m = com(m, 'jogador', 2, 2);
    m = com(m, 'criatura', 3, 3, { tocha: true });
    m = {
      ...m,
      luzes: [
        { id: 'l1', x: 4, y: 4, altura: 1, alcance: 4, cor: '#fff', acesa: true, andar: 0 },
        { id: 'l2', x: 5, y: 5, altura: 1, alcance: 4, cor: '#fff', acesa: false, andar: 0 },
      ],
    };
    expect(fontesDeLuz(m)).toEqual([
      { x: 1, y: 1, R: ALCANCE_TOCHA },
      { x: 3, y: 3, R: ALCANCE_TOCHA },
      { x: 4, y: 4, R: 4 },
    ]);
    expect(escuridaoAtiva(m)).toBe(true);
    expect(escuridaoAtiva(cripta())).toBe(false);
  });

  it('alcance da visão: o do mestre sem luz; com luz, ao menos 3 tochas', () => {
    expect(alcanceDaLinhaDeVisao(cripta(), OPCOES_PADRAO)).toBe(OPCOES_PADRAO.alcanceSemLuz);
    const comLuz = com(cripta(), 'jogador', 4, 7, { tocha: true });
    expect(alcanceDaLinhaDeVisao(comLuz, OPCOES_PADRAO)).toBe(ALCANCE_TOCHA * 3);
  });
});

describe('criaturas: infravisão e esconderijo', () => {
  // Jogador em x = 10 e goblin em x = 14: 4 quadrados (20 pés).
  const noEscuro = (infra: number, portaAberta: boolean, sangueFrio = false): Mapa => {
    let m: Mapa = {
      ...cripta(portaAberta),
      luzes: [
        { id: 'l', x: 2.4, y: 2.4, altura: 1, alcance: 0.5, cor: '#fff', acesa: true, andar: 0 },
      ],
    };
    m = com(m, 'jogador', 10, 7, { infravisao: infra });
    return com(m, 'criatura', 14, 7, { sangueFrio });
  };
  const goblin = (m: Mapa): Miniatura => m.miniaturas.find((t) => t.lado === 'criatura')!;

  it('jogador com infravisão vê criatura de sangue quente no escuro, com a porta aberta', () => {
    const m = noEscuro(12, true);
    expect(infravisaoVe(m, goblin(m), amostras(0, 255))).toBe(true);
    expect(escondidaDosJogadores(m, goblin(m), amostras(0, 255))).toBe(false);
  });

  it('não vê se a porta está fechada, se for de sangue frio, ou fora do alcance', () => {
    for (const m of [noEscuro(12, false), noEscuro(12, true, true), noEscuro(3, true)]) {
      expect(infravisaoVe(m, goblin(m), amostras(0, 255))).toBe(false);
      expect(escondidaDosJogadores(m, goblin(m), amostras(0, 255))).toBe(true);
    }
  });

  it('sob a névoa fica escondida; "sempre visível" e jogadores nunca se escondem', () => {
    const m = com(com(cripta(), 'criatura', 15, 7), 'jogador', 4, 7);
    const k = goblin(m);
    expect(escondidaDosJogadores(m, k, amostras(255, 0))).toBe(true);
    expect(escondidaDosJogadores(m, k, amostras(0, 0))).toBe(false);
    expect(escondidaDosJogadores(m, { ...k, sempreVisivel: true }, amostras(255, 255))).toBe(false);
    const j = m.miniaturas.find((t) => t.lado === 'jogador')!;
    expect(escondidaDosJogadores(m, j, amostras(255, 255))).toBe(false);
  });
});

describe('trajeto', () => {
  it('pontos intermediários a cada alcance/4, sem as pontas', () => {
    // Alcance 8 → passo 2; trajeto de 5 quadrados → 2 pontos (2 e 4).
    const op = { ...OPCOES_PADRAO, alcanceSemLuz: 8 };
    const pts = pontosDoTrajeto(cripta(), op, { x: 4, y: 7 }, { x: 9, y: 7 });
    expect(pts.map((p) => p.x)).toEqual([6, 8]);
  });
});
