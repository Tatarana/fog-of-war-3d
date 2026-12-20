import { describe, expect, it } from 'vitest';
import {
  alinhamentoDoFow,
  bloqueadoresDoMapa,
  converterDoFow,
  linhaBloqueada,
} from '../../src/motor';
import {
  ArquivoNevoaInvalido,
  lerArquivoNevoa,
  montarArquivoNevoa,
  type EstadoFow,
} from '../../src/shared/arquivo-nevoa';

const piso = (al = { pxPorQuadrado: 50, origemX: 10, origemY: 20 }) => ({
  chave: 'img',
  larguraPx: 1010,
  alturaPx: 520,
  alinhamento: al,
});

const estado = (): EstadoFow => ({
  walls: [
    { a: [10, 20], b: [510, 20] },
    { a: [510, 20], b: [510, 120], door: true, open: true },
    { a: [10, 120], b: [60, 120], door: true },
    { a: [5, 5], b: [5, 5] },
  ],
  tokPos: [{ x: 35, y: 45, torch: true, infra: 60 }, null, { x: 85, y: 45 }],
  crit: [
    { id: 'c1', name: 'Ogro', kind: 'monster', x: 135, y: 95, scale: 2, cold: true },
    { id: 'c2', name: '', kind: 'npc', x: 185, y: 95, show: true, torch: true },
  ],
  grid: {
    px: 50,
    ox: 10,
    oy: 20,
    objs: [
      { id: 'o1', k: 'c', x: 260, y: 270, r: 25 },
      { id: 'o2', k: 'r', x1: 410, y1: 220, x2: 310, y2: 320 },
    ],
    lights: [{ x: 60, y: 70, ft: 30, on: true }],
    pins: [
      {
        id: 'p1',
        kind: 'room',
        x: 60,
        y: 70,
        n: '1',
        text: 'Leia em voz alta.',
        notes: 'Ogro dorme.',
      },
      { id: 'p2', kind: 'trap', x: 110, y: 70, shown: true },
    ],
  },
});

describe('importar do fog-of-war', () => {
  it('lê o alinhamento do grid calibrado', () => {
    expect(alinhamentoDoFow({ px: 64, ox: 3, oy: 7 })).toEqual({
      pxPorQuadrado: 64,
      origemX: 3,
      origemY: 7,
    });
    expect(alinhamentoDoFow({ px: 0, ox: 0, oy: 0 })).toBeNull();
    expect(alinhamentoDoFow(null)).toBeNull();
  });

  it('converte paredes e portas de pixels para quadrados', () => {
    const { mapa, contagem } = converterDoFow(estado(), 'Cripta', piso());
    expect(mapa.nome).toBe('Cripta');
    expect(mapa.largura).toBe(20);
    expect(mapa.altura).toBe(10);
    // O segmento de tamanho zero some; colunas e blocos viram peças.
    expect(mapa.paredes).toHaveLength(1);
    expect(mapa.paredes[0]).toMatchObject({ a: [0, 0], b: [10, 0], andar: 0 });
    expect(mapa.portas).toHaveLength(2);
    expect(mapa.portas[0]).toMatchObject({ a: [10, 0], b: [10, 2], aberta: true, tipo: 'madeira' });
    expect(mapa.portas[1]).toMatchObject({ aberta: false, secreta: false });
    expect(contagem).toMatchObject({ portas: 2, objetos: 2, luzes: 1, notas: 2 });
  });

  it('colunas e blocos viram peças que bloqueiam a visão', () => {
    const { mapa } = converterDoFow(estado(), 'Cripta', piso());
    expect(mapa.pecas).toHaveLength(2);
    expect(mapa.pecas[0]).toMatchObject({
      modelo: 'coluna',
      x: 5,
      y: 5,
      largura: 1,
      profundidade: 1,
    });
    expect(mapa.pecas[1]).toMatchObject({
      modelo: 'bloco',
      x: 7,
      y: 5,
      largura: 2,
      profundidade: 2,
    });
    expect(mapa.pecas.every((p) => p.bloqueiaVisao)).toBe(true);
    const segs = bloqueadoresDoMapa(mapa);
    // Coluna centrada em (5, 5) com raio 0,5: a linha que a atravessa é bloqueada.
    expect(linhaBloqueada(3, 5, 7, 5, segs)).toBe(true);
    // Bloco de (6, 4) a (8, 6).
    expect(linhaBloqueada(7, 3, 7, 7, segs)).toBe(true);
    expect(linhaBloqueada(1, 3, 3, 3, segs)).toBe(false);
  });

  it('converte jogadores, criaturas, luzes e notas', () => {
    const { mapa } = converterDoFow(estado(), 'Cripta', piso());
    const jog = mapa.miniaturas.filter((t) => t.lado === 'jogador');
    expect(jog.map((t) => t.nome)).toEqual(['Jogador 1', 'Jogador 3']);
    expect(jog[0]).toMatchObject({ x: 0.5, y: 0.5, tocha: true, infravisao: 12 });
    const cri = mapa.miniaturas.filter((t) => t.lado === 'criatura');
    expect(cri[0]).toMatchObject({ nome: 'Ogro', tamanho: 2, sangueFrio: true, x: 2.5, y: 1.5 });
    expect(cri[1]).toMatchObject({ nome: 'Criatura 2', sempreVisivel: true, tocha: true });
    expect(mapa.luzes[0]).toMatchObject({ x: 1, y: 1, alcance: 6, acesa: true });
    expect(mapa.notas[0]).toMatchObject({
      tipo: 'sala',
      titulo: '1',
      texto: 'Leia em voz alta.\n\nNotas do mestre: Ogro dorme.',
      revelada: false,
    });
    expect(mapa.notas[1]).toMatchObject({ tipo: 'armadilha', titulo: 'Armadilha', revelada: true });
  });

  it('ignora dados estragados sem quebrar', () => {
    const ruim = {
      walls: [null, { a: [1, 'x'], b: [2, 2] }, { a: [0, 0] }],
      tokPos: 'nada',
      crit: [null, 3],
      grid: {
        px: 50,
        ox: 0,
        oy: 0,
        objs: [{ k: 'c', r: -1 }],
        lights: [{ ft: 0 }],
        pins: [{ kind: 'x' }],
      },
    } as unknown as EstadoFow;
    const { mapa } = converterDoFow(ruim, 'X', piso({ pxPorQuadrado: 50, origemX: 0, origemY: 0 }));
    expect(mapa.paredes).toHaveLength(0);
    expect(mapa.miniaturas).toHaveLength(0);
    expect(mapa.luzes).toHaveLength(0);
    expect(mapa.notas).toHaveLength(0);
  });
});

describe('arquivo .nevoa', () => {
  it('lê o que foi montado, com imagem, névoa e memória', async () => {
    const imagem = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
    const memoria = new Blob([new Uint8Array([9, 9])], { type: 'image/png' });
    const arquivo = montarArquivoNevoa({
      fotos: ['data:x', null],
      mapas: [{ id: 'm1', nome: 'Cripta', estado: estado(), imagem, nevoa: null, memoria }],
    });
    const c = await lerArquivoNevoa(arquivo);
    expect(c.fotos).toEqual(['data:x', null]);
    expect(c.mapas).toHaveLength(1);
    const m = c.mapas[0]!;
    expect(m.nome).toBe('Cripta');
    expect(m.estado.walls).toHaveLength(4);
    expect(m.estado.grid?.px).toBe(50);
    expect([...new Uint8Array(await m.imagem.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(m.imagem.type).toBe('image/jpeg');
    expect(m.nevoa).toBeNull();
    expect([...new Uint8Array(await m.memoria!.arrayBuffer())]).toEqual([9, 9]);
  });

  it('recusa arquivos que não são .nevoa', async () => {
    await expect(lerArquivoNevoa(new Blob(['abc']))).rejects.toBeInstanceOf(ArquivoNevoaInvalido);
    await expect(lerArquivoNevoa(new Blob(['XXXX\0\0\0\0']))).rejects.toBeInstanceOf(
      ArquivoNevoaInvalido,
    );
    const truncado = (
      await montarArquivoNevoa({
        fotos: [],
        mapas: [
          {
            id: 'm',
            nome: 'M',
            estado: estado(),
            imagem: new Blob([new Uint8Array(100)]),
            nevoa: null,
            memoria: null,
          },
        ],
      }).arrayBuffer()
    ).slice(0, -10);
    await expect(lerArquivoNevoa(new Blob([truncado]))).rejects.toBeInstanceOf(
      ArquivoNevoaInvalido,
    );
  });
});
