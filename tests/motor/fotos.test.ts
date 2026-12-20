import { describe, expect, it } from 'vitest';
import {
  adicionarMiniatura,
  converterDoFow,
  criarMapa,
  filtrarParaJogadores,
  novaMiniatura,
} from '../../src/motor';
import type { EstadoFow } from '../../src/shared/arquivo-nevoa';

const HASH = 'a'.repeat(64);

describe('fotos das miniaturas', () => {
  it('o import do fog-of-war põe a foto de cada slot no jogador certo', () => {
    const estado: EstadoFow = {
      walls: [],
      tokPos: [{ x: 75, y: 75 }, null, { x: 125, y: 75 }],
      crit: [],
      grid: { px: 50, ox: 0, oy: 0 },
    };
    const piso = {
      chave: 'i',
      larguraPx: 500,
      alturaPx: 500,
      alinhamento: { pxPorQuadrado: 50, origemX: 0, origemY: 0 },
    };
    const { mapa } = converterDoFow(estado, 'X', piso, [HASH, null, null]);
    const [j1, j3] = mapa.miniaturas;
    expect(j1?.aparencia).toEqual({ tipo: 'foto', chave: HASH });
    expect(j3?.nome).toBe('Jogador 3');
    expect(j3?.aparencia.tipo).toBe('peao');
  });

  it('a TV recebe o hash da foto só das miniaturas à vista', () => {
    let m = { ...criarMapa('t'), largura: 20, altura: 20 };
    const vista = {
      ...novaMiniatura(m, 'jogador', { x: 2, y: 2 }),
      aparencia: { tipo: 'foto' as const, chave: HASH },
    };
    m = adicionarMiniatura(m, vista);
    const oculta = {
      ...novaMiniatura(m, 'criatura', { x: 3, y: 3 }),
      aparencia: { tipo: 'foto' as const, chave: 'b'.repeat(64) },
    };
    m = adicionarMiniatura(m, oculta);
    const cena = filtrarParaJogadores({
      mapa: m,
      descoberto: () => true,
      escondida: (t) => t.id === oculta.id,
      escuridaoAtiva: false,
      corte: 'rebaixadas',
      sal: 's',
    });
    expect(cena.miniaturas).toHaveLength(1);
    expect(cena.miniaturas[0]?.foto).toBe(HASH);
    expect(JSON.stringify(cena)).not.toContain('b'.repeat(64));
  });
});
