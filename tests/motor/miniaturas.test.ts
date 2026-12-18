import { describe, expect, it } from 'vitest';
import {
  COR_DE_CRIATURA,
  CORES_DE_JOGADOR,
  adicionarMiniatura,
  apagarMiniatura,
  atualizarMiniatura,
  centroDoQuadrado,
  criarMapa,
  miniaturaEm,
  novaMiniatura,
} from '../../src/motor';

describe('miniaturas', () => {
  it('jogadores ganham nome e cor em sequência; criaturas, vermelho', () => {
    let m = criarMapa('Teste');
    const a = novaMiniatura(m, 'jogador', { x: 1, y: 1 });
    m = adicionarMiniatura(m, a);
    const b = novaMiniatura(m, 'jogador', { x: 2, y: 2 });
    expect([a.nome, b.nome]).toEqual(['Jogador 1', 'Jogador 2']);
    expect(a.aparencia).toEqual({ tipo: 'peao', cor: CORES_DE_JOGADOR[0] });
    expect(b.aparencia).toEqual({ tipo: 'peao', cor: CORES_DE_JOGADOR[1] });
    expect(novaMiniatura(m, 'criatura', { x: 0, y: 0 }).aparencia).toEqual({
      tipo: 'peao',
      cor: COR_DE_CRIATURA,
    });
  });

  it('alterar e apagar não mexem no mapa original', () => {
    const m0 = criarMapa('Teste');
    const t = novaMiniatura(m0, 'jogador', { x: 1, y: 1 });
    const m = adicionarMiniatura(m0, t);
    const alterado = atualizarMiniatura(m, t.id, { x: 5, tocha: true });
    expect(alterado.miniaturas[0]).toMatchObject({ x: 5, tocha: true });
    expect(m.miniaturas[0]?.x).toBe(1);
    expect(apagarMiniatura(m, t.id).miniaturas).toEqual([]);
  });

  it('o centro do quadrado depende do tamanho', () => {
    expect(centroDoQuadrado({ x: 3.2, y: 4.9 })).toEqual({ x: 3.5, y: 4.5 });
    expect(centroDoQuadrado({ x: 3.2, y: 4.9 }, 2)).toEqual({ x: 3, y: 5 });
  });

  it('encontra a miniatura sob o ponto', () => {
    const m0 = criarMapa('Teste');
    const t = novaMiniatura(m0, 'jogador', { x: 3.5, y: 3.5 });
    const m = adicionarMiniatura(m0, t);
    expect(miniaturaEm(m, { x: 3.6, y: 3.4 })?.id).toBe(t.id);
    expect(miniaturaEm(m, { x: 5, y: 5 })).toBeNull();
  });
});
