/** Agente de IA (etapa 6): token, projeto e ferramentas do MCP, de ponta a ponta no Worker. */
import { SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { deflarRaw } from '../../src/shared/png';
import { trechosDoMapa, type ManifestoDoProjeto } from '../../src/shared/projeto-ia';
import { api, BASE, entrar, semear } from './ajuda';

beforeEach(semear);

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const LARGURA = 12;
const ALTURA = 8;

function mapaVazio(id: string): Record<string, unknown> {
  return {
    formato: 1,
    id,
    nome: 'Cripta do teste',
    largura: LARGURA,
    altura: ALTURA,
    tema: 'masmorra',
    piso: null,
    pisoDesenhado: '',
    paredes: [],
    portas: [],
    pecas: [],
    luzes: [],
    miniaturas: [],
    notas: [],
    projeto: {
      codigo: '',
      referencia: {
        chave: 'r',
        larguraPx: 480,
        alturaPx: 320,
        alinhamento: { pxPorQuadrado: 40, origemX: 0, origemY: 0 },
      },
    },
    comentarios: [],
  };
}

async function enviarArquivo(
  cookie: string,
  m: string,
  nome: string,
  corpo: Uint8Array,
): Promise<Response> {
  return SELF.fetch(`${BASE}/api/campanhas/c1/mapas/${m}/projeto/arquivos/${nome}`, {
    method: 'PUT',
    headers: { Cookie: cookie, Origin: BASE, 'Content-Type': 'application/octet-stream' },
    body: corpo,
  });
}

/** Cria o mapa, envia os arquivos e registra o projeto; devolve o código. */
async function criarProjeto(cookie: string, m: string): Promise<string> {
  const g = await api(`/api/campanhas/c1/mapas/${m}`, {
    cookie,
    metodo: 'PUT',
    corpo: {
      ordem: 0,
      mapa: mapaVazio(m),
      imagemKey: null,
      nevoaKey: null,
      memoriaKey: null,
      versaoBase: 0,
    },
  });
  expect(g.status).toBe(201);
  const trechos = trechosDoMapa(LARGURA, ALTURA);
  for (const t of trechos) {
    expect((await enviarArquivo(cookie, m, `trecho-${t.i}-${t.j}.jpg`, JPEG)).status).toBe(201);
    const cinza = new Uint8Array(t.larguraPx * t.alturaPx * 4).fill(128);
    expect(
      (await enviarArquivo(cookie, m, `trecho-${t.i}-${t.j}.rgbaz`, await deflarRaw(cinza))).status,
    ).toBe(201);
  }
  expect((await enviarArquivo(cookie, m, 'visao-geral.jpg', JPEG)).status).toBe(201);
  const man: ManifestoDoProjeto = {
    versao: 1,
    largura: LARGURA,
    altura: ALTURA,
    pxPorQuadrado: 40,
    margemPx: 28,
    trechos,
    visaoGeral: { larguraPx: 10, alturaPx: 10, pxPorQuadrado: 1, margemPx: 0 },
  };
  expect(
    (
      await enviarArquivo(
        cookie,
        m,
        'manifesto.json',
        new TextEncoder().encode(JSON.stringify(man)),
      )
    ).status,
  ).toBe(201);
  const r = await api(`/api/campanhas/c1/mapas/${m}/projeto`, { cookie, metodo: 'POST' });
  expect(r.status).toBe(201);
  return ((await r.json()) as { codigo: string }).codigo;
}

let id = 0;
async function mcp(
  token: string,
  metodo: string,
  params?: unknown,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- resposta JSON-RPC lida livremente no teste
): Promise<{ status: number; corpo: any }> {
  const r = await SELF.fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: ++id,
      method: metodo,
      ...(params ? { params } : {}),
    }),
  });
  return { status: r.status, corpo: r.status === 202 ? null : await r.json() };
}

const ferramenta = async (token: string, name: string, args: Record<string, unknown>) =>
  (await mcp(token, 'tools/call', { name, arguments: args })).corpo.result as {
    content: { type: string; text?: string; data?: string; mimeType?: string }[];
    isError?: boolean;
  };

async function novoToken(cookie: string): Promise<string> {
  const r = await api('/api/agente/tokens', { cookie, metodo: 'POST', corpo: { nome: 'Teste' } });
  expect(r.status).toBe(201);
  return ((await r.json()) as { token: string }).token;
}

describe('agente de IA', () => {
  it('sem token o MCP recusa; com token revogado também', async () => {
    const r = await SELF.fetch(`${BASE}/mcp`, { method: 'POST', body: '{}' });
    expect(r.status).toBe(401);
    const mestre = await entrar('mestre@dev.local');
    const token = await novoToken(mestre);
    expect((await mcp(token, 'tools/list')).status).toBe(200);
    const lista = (await (await api('/api/agente/tokens', { cookie: mestre })).json()) as {
      id: string;
    }[];
    expect(
      (await api(`/api/agente/tokens/${lista[0]!.id}`, { cookie: mestre, metodo: 'DELETE' }))
        .status,
    ).toBe(204);
    expect((await mcp(token, 'tools/list')).status).toBe(401);
  });

  it('o agente abre o projeto, edita, confere e responde comentário sem desfazer o mestre', async () => {
    const mestre = await entrar('mestre@dev.local');
    const codigo = await criarProjeto(mestre, 'm-agente-1');
    expect(codigo).toMatch(/^[A-Z2-9]{6}$/);
    const token = await novoToken(mestre);

    const ini = await mcp(token, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 't', version: '1' },
    });
    expect(ini.corpo.result.instructions).toContain('abrir_projeto');
    const nomes = (await mcp(token, 'tools/list')).corpo.result.tools.map(
      (t: { name: string }) => t.name,
    );
    expect(nomes).toEqual(
      expect.arrayContaining([
        'abrir_projeto',
        'ver_trecho',
        'editar_mapa',
        'conferir',
        'ver_comentarios',
      ]),
    );

    const aberto = await ferramenta(token, 'abrir_projeto', { projeto: codigo });
    expect(aberto.content[0]!.text).toContain('12 × 8 quadrados');
    expect(aberto.content[1]!.mimeType).toBe('image/jpeg');
    // Também pelo nome.
    expect(
      (await ferramenta(token, 'abrir_projeto', { projeto: 'cripta do teste' })).isError,
    ).toBeFalsy();

    const trecho = await ferramenta(token, 'ver_trecho', { projeto: codigo, x: 3, y: 3 });
    expect(trecho.content[1]!.mimeType).toBe('image/jpeg');

    const erro = await ferramenta(token, 'editar_mapa', {
      projeto: codigo,
      operacoes: [{ op: 'piso', de: [1, 1], ate: [40, 4] }],
    });
    expect(erro.isError).toBe(true);
    expect(erro.content[0]!.text).toMatch(/fora do mapa/);

    const feito = await ferramenta(token, 'editar_mapa', {
      projeto: codigo,
      operacoes: [
        { op: 'piso', de: [1, 1], ate: [6, 6] },
        { op: 'piso', de: [6, 2], ate: [11, 4] },
        { op: 'parede', de: [6, 1], ate: [6, 6] },
        { op: 'porta', de: [6, 2], ate: [6, 3], tipo: 'madeira' },
      ],
    });
    expect(feito.isError).toBeFalsy();
    expect(feito.content[0]!.text).toContain('Problemas: nenhum');

    const conf = await ferramenta(token, 'conferir', { projeto: codigo, x: 5, y: 2 });
    expect(conf.content[1]!.mimeType).toBe('image/png');
    expect(conf.content[0]!.text).toContain('P1 = porta');

    // Coluna e poço de lava: a coluna aparece na conferência e no estado; o poço, no piso em texto.
    const extras = await ferramenta(token, 'editar_mapa', {
      projeto: codigo,
      operacoes: [
        { op: 'coluna', em: [3.5, 3.5], diametro: 0.8 },
        { op: 'poco', de: [8, 2], ate: [10, 4], tipo: 'lava' },
      ],
    });
    expect(extras.isError).toBeFalsy();
    expect(extras.content[0]!.text).toContain('colunas: 1; poços: lava 4');
    const comColuna = await ferramenta(token, 'conferir', { projeto: codigo, x: 3, y: 3 });
    expect(comColuna.content[0]!.text).toContain('K1 = coluna');
    const estado = await ferramenta(token, 'ver_mapa', { projeto: codigo });
    expect(estado.content[0]!.text).toMatch(/Colunas: 1\n- \S+: em \[3\.5, 3\.5\]/);
    expect(estado.content[0]!.text).toMatch(/#~~/);

    // Lupa: recorte ampliado (3×), dentro do trecho, com meias linhas.
    const lupa = await ferramenta(token, 'ampliar', { projeto: codigo, x: 6, y: 2.5, lado: 3 });
    expect(lupa.isError).toBeFalsy();
    expect(lupa.content[0]!.text).toContain('120 px por quadrado');
    expect(lupa.content[1]!.mimeType).toBe('image/png');

    // O mestre corrige à mão (troca a porta por ferro) e deixa um comentário; grava pela API, como o Modo DM.
    const lido = (await (
      await api('/api/campanhas/c1/mapas/m-agente-1', { cookie: mestre })
    ).json()) as {
      versao: number;
      mapa: Record<string, unknown> & { portas: Record<string, unknown>[] };
    };
    const mapaDoMestre = {
      ...lido.mapa,
      portas: lido.mapa.portas.map((p) => ({ ...p, tipo: 'ferro' })),
      comentarios: [
        {
          id: 'k1',
          x: 10.5,
          y: 3,
          texto: 'Falta uma porta aqui, para o vazio.',
          criadoEm: 1,
          resolvido: false,
        },
      ],
    };
    const gravou = await api('/api/campanhas/c1/mapas/m-agente-1', {
      cookie: mestre,
      metodo: 'PUT',
      corpo: {
        ordem: 0,
        mapa: mapaDoMestre,
        imagemKey: null,
        nevoaKey: null,
        memoriaKey: null,
        versaoBase: lido.versao,
      },
    });
    expect(gravou.status).toBe(200);

    const coment = await ferramenta(token, 'ver_comentarios', { projeto: codigo });
    expect(coment.content[0]!.text).toContain('Falta uma porta');
    const resp = await ferramenta(token, 'editar_mapa', {
      projeto: codigo,
      operacoes: [
        { op: 'porta', de: [11, 2], ate: [11, 3], tipo: 'grade' },
        { op: 'responder_comentario', id: 'k1', resposta: 'Pus uma grade em x=11.' },
      ],
    });
    expect(resp.isError).toBeFalsy();
    const final = (await (
      await api('/api/campanhas/c1/mapas/m-agente-1', { cookie: mestre })
    ).json()) as {
      mapa: { portas: { tipo: string }[]; comentarios: { resolvido: boolean }[] };
    };
    expect(final.mapa.portas.map((p) => p.tipo).sort()).toEqual(['ferro', 'grade']);
    expect(final.mapa.comentarios[0]!.resolvido).toBe(true);
    const versao = await api('/api/campanhas/c1/mapas/m-agente-1/versao', { cookie: mestre });
    expect(((await versao.json()) as { versao: number }).versao).toBe(5);
  });

  it('o agente não vê projetos de campanhas onde o usuário não é mestre', async () => {
    const mestre = await entrar('mestre@dev.local');
    const codigo = await criarProjeto(mestre, 'm-agente-2');
    const jogador = await entrar('jogador@dev.local');
    const token = await novoToken(jogador);
    const r = await ferramenta(token, 'abrir_projeto', { projeto: codigo });
    expect(r.isError).toBe(true);
    expect(
      (await enviarArquivo(jogador, 'm-agente-2', 'manifesto.json', new Uint8Array([123, 125])))
        .status,
    ).toBe(403);
  });
});
