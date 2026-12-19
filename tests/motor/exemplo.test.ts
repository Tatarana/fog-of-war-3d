import { describe, expect, it } from 'vitest';
import { EXEMPLO_PORTAS, criarMapa, montarMasmorraDeExemplo } from '../../src/motor';

describe('masmorra de exemplo', () => {
  const vazio = criarMapa('Exemplo', {
    chave: 'img',
    larguraPx: 21 + 28 * 48,
    alturaPx: 14 + 22 * 48,
    alinhamento: { pxPorQuadrado: 100, origemX: 0, origemY: 0 },
  });
  const m = montarMasmorraDeExemplo(vazio);

  it('vem com o grid alinhado à imagem', () => {
    expect(m.piso?.alinhamento).toEqual({ pxPorQuadrado: 48, origemX: 21, origemY: 14 });
    expect([m.largura, m.altura]).toEqual([28, 22]);
  });

  it('vem com paredes, todas as portas e as miniaturas', () => {
    expect(m.paredes.length).toBeGreaterThan(30);
    expect(m.portas).toHaveLength(EXEMPLO_PORTAS.length);
    expect(m.miniaturas.map((t) => t.nome)).toEqual([
      'Aria',
      'Brom',
      'Lia',
      'Goblin',
      'Ogro',
      'Esqueleto',
    ]);
  });

  it('não deixa parede atravessando o vão de nenhuma porta', () => {
    for (const p of m.portas) {
      const meio = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2] as const;
      const tapando = m.paredes.filter((w) => {
        const [ax, ay] = w.a;
        const [bx, by] = w.b;
        const dentro =
          Math.min(ax, bx) - 1e-6 <= meio[0] &&
          meio[0] <= Math.max(ax, bx) + 1e-6 &&
          Math.min(ay, by) - 1e-6 <= meio[1] &&
          meio[1] <= Math.max(ay, by) + 1e-6;
        const alinhada = Math.abs((bx - ax) * (meio[1] - ay) - (by - ay) * (meio[0] - ax)) < 1e-6;
        return dentro && alinhada;
      });
      expect(tapando).toEqual([]);
    }
  });
});
