/** Portado de `fog-of-war-cloud/tests/motor/camadas.test.ts`, com o formato novo e a camada de visão. */
import { describe, expect, it } from 'vitest';
import {
  ESCURIDAO_LEMBRADA,
  OPCOES_PADRAO,
  adicionarMiniatura,
  carimbar,
  comporCobertura,
  comporEscuridao,
  enquadrarCamadas,
  marcarTrajetoNaMemoria,
  novaMiniatura,
  preencherTudo,
  type Camada,
  type Contexto2D,
  type Mapa,
} from '../../src/motor';
import { cripta } from './cenas';

/** Contexto 2D falso que registra as operações, para conferir a ordem de composição. */
function camadaGravadora(nome: string): Camada & { ops: string[] } {
  const ops: string[] = [];
  const registra =
    (op: string) =>
    (...args: unknown[]) => {
      ops.push(
        `${op}(${args.map((a) => (typeof a === 'object' && a ? ((a as { nome?: string }).nome ?? '…') : String(a))).join(',')})`,
      );
    };
  const estado = {
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '#000' as unknown,
    strokeStyle: '#000' as unknown,
    lineWidth: 1,
    lineJoin: 'miter',
  };
  const ctx = new Proxy(estado, {
    get(alvo, chave: string) {
      if (chave in alvo) return alvo[chave as keyof typeof alvo];
      if (chave === 'createRadialGradient') return () => ({ addColorStop() {} });
      return registra(chave);
    },
    set(alvo, chave: string, valor) {
      if (chave === 'globalCompositeOperation') ops.push(`modo=${String(valor)}`);
      if (chave === 'fillStyle' && typeof valor === 'string') ops.push(`cor=${valor}`);
      (alvo as Record<string, unknown>)[chave] = valor;
      return true;
    },
  }) as unknown as Contexto2D;
  return { ctx, imagem: { nome } as unknown as CanvasImageSource, largura: 100, altura: 70, ops };
}

const comJogador = (extra = {}): Mapa => {
  const m = cripta();
  return adicionarMiniatura(m, { ...novaMiniatura(m, 'jogador', { x: 4, y: 7 }), ...extra });
};

describe('enquadrarCamadas', () => {
  it('24 px por quadrado, limitado a 2048 px no lado maior', () => {
    expect(enquadrarCamadas(0, 0, 20, 14)).toMatchObject({ K: 24, largura: 480, altura: 336 });
    expect(enquadrarCamadas(0, 0, 256, 100)).toMatchObject({ K: 8, largura: 2048, altura: 800 });
  });

  it('aceita áreas que começam antes de zero', () => {
    expect(enquadrarCamadas(-0.5, 0, 9.5, 10)).toMatchObject({ largura: 240, altura: 240 });
  });
});

describe('pincel e preencher', () => {
  it('revelar apaga (destination-out); cobrir pinta (source-over)', () => {
    const nevoa = camadaGravadora('nevoa');
    carimbar(nevoa, 1, 1, 0.5, true);
    expect(nevoa.ops[0]).toBe('modo=destination-out');
    expect(nevoa.ops.at(-1)).toBe('modo=source-over');
  });

  it('cobrir tudo também apaga a memória; revelar tudo não mexe nela', () => {
    const nevoa = camadaGravadora('nevoa');
    const memoria = camadaGravadora('memoria');
    preencherTudo(nevoa, memoria, true);
    expect(memoria.ops).toEqual([]);
    preencherTudo(nevoa, memoria, false);
    expect(memoria.ops).toContain('clearRect(0,0,100,70)');
  });
});

describe('comporCobertura', () => {
  it('névoa, depois memória (se lembrar) e visão de cada jogador, em destination-out', () => {
    const [cob, vis, nevoa, mem] = ['cobertura', 'visao', 'nevoa', 'memoria'].map(
      camadaGravadora,
    ) as [
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
    ];
    const mudou = comporCobertura(cob, vis, nevoa, mem, comJogador(), OPCOES_PADRAO);
    expect(mudou).toBe(true);
    const ordem = cob.ops.filter((o) => o.startsWith('modo=') || o.startsWith('drawImage'));
    expect(ordem.slice(0, 4)).toEqual([
      'modo=source-over',
      'drawImage(nevoa,0,0)',
      'modo=destination-out',
      'drawImage(memoria,0,0)',
    ]);
    // 1 jogador: um preenchimento e um traço de margem em cada camada.
    for (const c of [cob, vis, mem]) {
      expect(c.ops.filter((o) => o === 'fill()')).toHaveLength(1);
      expect(c.ops.filter((o) => o === 'stroke()')).toHaveLength(1);
    }
    expect(cob.ops.at(-1)).toBe('modo=source-over');
  });

  it('criaturas não revelam nada', () => {
    const m = cripta();
    const comCriatura = adicionarMiniatura(m, novaMiniatura(m, 'criatura', { x: 4, y: 7 }));
    const [cob, vis, nevoa, mem] = ['c', 'v', 'n', 'm'].map(camadaGravadora) as [
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
    ];
    expect(comporCobertura(cob, vis, nevoa, mem, comCriatura, OPCOES_PADRAO)).toBe(false);
    expect(cob.ops).not.toContain('fill()');
  });

  it('sem "revelar ao mover", só a névoa do mestre vale e a memória não muda', () => {
    const [cob, vis, nevoa, mem] = ['c', 'v', 'n', 'm'].map(camadaGravadora) as [
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
      ReturnType<typeof camadaGravadora>,
    ];
    expect(
      comporCobertura(cob, vis, nevoa, mem, comJogador(), {
        ...OPCOES_PADRAO,
        revelarAoMover: false,
      }),
    ).toBe(false);
    expect(cob.ops).not.toContain('fill()');
    expect(mem.ops).toEqual([]);
  });
});

describe('comporEscuridao', () => {
  it('com "lembrar", o fundo é só escurecido; cada luz abre uma área recortada', () => {
    const esc = camadaGravadora('escuridao');
    comporEscuridao(esc, comJogador({ tocha: true }), { ...OPCOES_PADRAO, lembrarVisto: true });
    expect(esc.ops).toContain(`cor=${ESCURIDAO_LEMBRADA}`);
    expect(esc.ops.filter((o) => o === 'clip()')).toHaveLength(1);
  });

  it('sem "lembrar", o fundo é preto', () => {
    const esc = camadaGravadora('escuridao');
    comporEscuridao(esc, comJogador({ tocha: true }), { ...OPCOES_PADRAO, lembrarVisto: false });
    expect(esc.ops).toContain('cor=#000');
  });
});

describe('marcarTrajetoNaMemoria', () => {
  it('guarda a visão dos pontos intermediários; trajeto curto não muda nada', () => {
    const op = { ...OPCOES_PADRAO, alcanceSemLuz: 8 };
    const mem = camadaGravadora('memoria');
    expect(marcarTrajetoNaMemoria(mem, cripta(), op, { x: 4, y: 7 }, { x: 9, y: 7 })).toBe(true);
    expect(mem.ops.filter((o) => o === 'fill()')).toHaveLength(2);
    const outra = camadaGravadora('memoria');
    expect(marcarTrajetoNaMemoria(outra, cripta(), op, { x: 4, y: 7 }, { x: 4.5, y: 7 })).toBe(
      false,
    );
  });
});
