import { describe, expect, it } from 'vitest';
import {
  ALCANCE_MAXIMO,
  ALCANCE_TOCHA,
  MODELOS_DE_LUZ,
  adicionarLuz,
  adicionarMiniatura,
  alternarLuz,
  apagarLuz,
  aplicarModeloDeLuz,
  atualizarLuz,
  criarMapa,
  duplicarLuz,
  escuridaoAtiva,
  filtrarParaJogadores,
  fontesDaCena,
  luzEm,
  novaLuz,
  novaMiniatura,
} from '../../src/motor';

const mapa = () => ({ ...criarMapa('t'), largura: 20, altura: 20 });

describe('luzes', () => {
  it('o catálogo tem ids únicos e cores válidas', () => {
    expect(new Set(MODELOS_DE_LUZ.map((m) => m.id)).size).toBe(MODELOS_DE_LUZ.length);
    for (const m of MODELOS_DE_LUZ) expect(m.cor).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('põe, altera, apaga e acende a luz', () => {
    const l = novaLuz('vela', { x: 3, y: 4 });
    expect(l).toMatchObject({ x: 3, y: 4, alcance: 2, acesa: true });
    let m = adicionarLuz(mapa(), l);
    expect(escuridaoAtiva(m)).toBe(true);
    m = alternarLuz(m, l.id);
    expect(m.luzes[0]?.acesa).toBe(false);
    expect(escuridaoAtiva(m)).toBe(false);
    m = atualizarLuz(m, l.id, { alcance: 99, altura: -1, cor: 'azul' });
    expect(m.luzes[0]).toMatchObject({ alcance: ALCANCE_MAXIMO, altura: 0.1, cor: l.cor });
    m = aplicarModeloDeLuz(m, l.id, 'magica');
    expect(m.luzes[0]).toMatchObject({ alcance: 8, altura: 2, cor: '#9cc6ff' });
    expect(apagarLuz(m, l.id).luzes).toHaveLength(0);
  });

  it('duplica ao lado e acha a luz mais próxima', () => {
    const l = novaLuz('tocha', { x: 5, y: 5 });
    const d = duplicarLuz(adicionarLuz(mapa(), l), l.id);
    expect(d?.mapa.luzes).toHaveLength(2);
    expect(d?.mapa.luzes[1]).toMatchObject({ x: 6, y: 5 });
    expect(luzEm(d!.mapa, { x: 5.9, y: 5.1 }, 0.5)?.id).toBe(d?.luzId);
    expect(luzEm(d!.mapa, { x: 9, y: 9 }, 0.5)).toBeNull();
  });

  it('as fontes da cena trazem as tochas primeiro e as fixas da mais próxima para a mais longe', () => {
    let m = mapa();
    const longe = novaLuz('tocha', { x: 18, y: 18 });
    const perto = novaLuz('lampiao', { x: 2, y: 2 });
    const apagada = { ...novaLuz('vela', { x: 1, y: 1 }), acesa: false };
    m = adicionarLuz(adicionarLuz(adicionarLuz(m, longe), perto), apagada);
    const t = { ...novaMiniatura(m, 'jogador', { x: 10, y: 10 }), tocha: true };
    m = adicionarMiniatura(m, t);
    const f = fontesDaCena(m, { x: 0, y: 0 });
    expect(f.map((q) => q.chave)).toEqual([`t:${t.id}`, `l:${perto.id}`, `l:${longe.id}`]);
    expect(f[0]).toMatchObject({ alcance: ALCANCE_TOCHA, x: 10, y: 10 });
  });

  it('a TV só recebe as luzes acesas em área descoberta', () => {
    let m = mapa();
    const vista = novaLuz('tocha', { x: 2, y: 2 });
    const escondida = novaLuz('tocha', { x: 15, y: 15 });
    const apagada = { ...novaLuz('tocha', { x: 3, y: 3 }), acesa: false };
    m = adicionarLuz(adicionarLuz(adicionarLuz(m, vista), escondida), apagada);
    const cena = filtrarParaJogadores({
      mapa: m,
      descoberto: (x, y) => x < 10 && y < 10,
      escondida: () => false,
      escuridaoAtiva: true,
      corte: 'rebaixadas',
      sal: 's',
    });
    expect(cena.luzes).toHaveLength(1);
    expect(cena.luzes[0]).toMatchObject({ x: 2, y: 2, alcance: ALCANCE_TOCHA });
    expect(cena.luzes[0]?.id).not.toBe(vista.id);
  });
});
