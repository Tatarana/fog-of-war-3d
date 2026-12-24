/** Projeto criado pelo agente: código, envio da imagem, página de preparo e grid, sem o Modo DM. */
import { SELF, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { trechosDoMapa } from '../../src/shared/projeto-ia';
import { api, BASE, entrar, semear } from './ajuda';

beforeEach(semear);

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

async function novoToken(email: string): Promise<string> {
  const r = await api('/api/agente/tokens', {
    cookie: await entrar(email),
    metodo: 'POST',
    corpo: { nome: 'Teste' },
  });
  return ((await r.json()) as { token: string }).token;
}

interface Resposta {
  texto: string;
  imagens: number;
  erro: boolean;
}

async function usar(token: string, name: string, args: object): Promise<Resposta> {
  const r = await SELF.fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const { result } = (await r.json()) as {
    result: { content: { type: string; text?: string }[]; isError?: boolean };
  };
  return {
    texto: result.content.map((c) => c.text ?? '').join('\n'),
    imagens: result.content.filter((c) => c.type === 'image').length,
    erro: !!result.isError,
  };
}

const pagina = (token: string, caminho: string, init: RequestInit = {}): Promise<Response> =>
  SELF.fetch(`${BASE}/api/preparo${caminho}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}` },
  });

const concluir = (token: string, corpo: object): Promise<Response> =>
  pagina(token, '/concluir', { method: 'POST', body: JSON.stringify(corpo) });

const tokenDoLink = (texto: string): string => /preparar\.html#([\w-]{43})/.exec(texto)![1]!;

/** Cria o projeto e envia a imagem; devolve o código e o endereço de envio. */
async function criar(token: string): Promise<{ codigo: string; envio: string }> {
  const r = await usar(token, 'criar_projeto', { nome: 'Gruta' });
  expect(r.erro).toBe(false);
  const codigo = /Projeto ([A-Z2-9]{6})/.exec(r.texto)![1]!;
  const envio = /"(http[^"]+\/api\/envio\/[\w-]{43})"/.exec(r.texto)![1]!;
  return { codigo, envio };
}

const mandar = (envio: string, corpo: Uint8Array): Promise<Response> =>
  SELF.fetch(envio, { method: 'PUT', body: corpo });

/** Faz o papel da página: envia os arquivos e conclui com um grid de 40 px. */
async function fingirPagina(token: string, larguraPx = 480, alturaPx = 320): Promise<Response> {
  const trechos = trechosDoMapa(larguraPx / 40, alturaPx / 40);
  for (const t of trechos)
    expect(
      (await pagina(token, `/arquivos/trecho-${t.i}-${t.j}.jpg`, { method: 'PUT', body: JPEG }))
        .status,
    ).toBe(201);
  await pagina(token, '/arquivos/visao-geral.jpg', { method: 'PUT', body: JPEG });
  await pagina(token, '/arquivos/manifesto.json', {
    method: 'PUT',
    body: JSON.stringify({
      versao: 1,
      largura: larguraPx / 40,
      altura: alturaPx / 40,
      pxPorQuadrado: 40,
      margemPx: 28,
      trechos,
      visaoGeral: { larguraPx: 10, alturaPx: 10, pxPorQuadrado: 1, margemPx: 0 },
    }),
  });
  return concluir(token, {
    tipo: 'pronto',
    larguraPx,
    alturaPx,
    alinhamento: { pxPorQuadrado: 40, origemX: 0, origemY: 0 },
    origem: 'achado',
    confianca: 0.8,
  });
}

describe('projeto criado pelo agente', () => {
  it('do arquivo ao mapa vazio, e o grid muda só enquanto nada foi montado', async () => {
    const token = await novoToken('mestre@dev.local');
    const { codigo, envio } = await criar(token);

    // Antes da imagem, as outras ferramentas dizem o que falta.
    expect((await usar(token, 'definir_grid', { projeto: codigo })).texto).toContain(
      'não tem imagem',
    );
    expect((await usar(token, 'abrir_projeto', { projeto: codigo })).texto).toContain(
      'não tem imagem',
    );

    expect((await mandar(envio, new TextEncoder().encode('não é imagem'))).status).toBe(415);
    expect((await mandar(envio, JPEG)).status).toBe(201);
    expect((await mandar(envio, JPEG)).status).toBe(404); // serve uma vez

    // Sem navegador remoto no teste: vem o link da página.
    const link = await usar(token, 'definir_grid', { projeto: codigo });
    const t1 = tokenDoLink(link.texto);
    expect(await (await pagina(t1, '')).json()).toEqual({ nome: 'Gruta', pedido: null });
    expect(new Uint8Array(await (await pagina(t1, '/imagem')).arrayBuffer())).toEqual(JPEG);
    expect((await fingirPagina(t1)).status).toBe(201);
    expect((await pagina(t1, '')).status).toBe(401); // o token acaba junto

    const grid = await usar(token, 'definir_grid', { projeto: codigo });
    expect(grid.texto).toContain('12 × 8 quadrados');
    expect(grid.imagens).toBe(2);
    expect((await usar(token, 'abrir_projeto', { projeto: 'gruta' })).texto).toContain(codigo);

    // Refaz com uma marca, com o mapa ainda vazio.
    const marca = { projeto: codigo, de: [0, 0], ate: [400, 200], quadrados: 10 };
    const t2 = tokenDoLink((await usar(token, 'definir_grid', marca)).texto);
    expect(((await (await pagina(t2, '')).json()) as { pedido: unknown }).pedido).toEqual({
      tipo: 'marca',
      de: [0, 0],
      ate: [400, 200],
      quadrados: 10,
    });
    expect((await fingirPagina(t2, 800, 320)).status).toBe(200);
    expect((await usar(token, 'definir_grid', { projeto: codigo })).texto).toContain('20 × 8');

    // Com um link em aberto, o agente monta algo: a página já não pode trocar o grid.
    const t3 = tokenDoLink((await usar(token, 'definir_grid', marca)).texto);
    const ed = await usar(token, 'editar_mapa', {
      projeto: codigo,
      operacoes: [{ op: 'piso', de: [1, 1], ate: [4, 4] }],
    });
    expect(ed.erro).toBe(false);
    expect((await fingirPagina(t3)).status).toBe(409);
    expect((await usar(token, 'definir_grid', marca)).texto).toContain('não muda mais');
  });

  it('sem grid achado, mostra a régua e aceita a marca', async () => {
    const token = await novoToken('mestre@dev.local');
    const { codigo, envio } = await criar(token);
    await mandar(envio, JPEG);
    const t = tokenDoLink((await usar(token, 'definir_grid', { projeto: codigo })).texto);
    await pagina(t, '/arquivos/regua.jpg', { method: 'PUT', body: JPEG });
    expect((await concluir(t, { tipo: 'sem_grid', larguraPx: 480, alturaPx: 320 })).status).toBe(
      200,
    );
    const r = await usar(token, 'definir_grid', { projeto: codigo });
    expect(r.texto).toContain('Não achei o grid');
    expect(r.imagens).toBe(1);
    expect((await usar(token, 'abrir_projeto', { projeto: codigo })).texto).toContain(
      'definir_grid',
    );
    const ruim = await usar(token, 'definir_grid', { projeto: codigo, de: [0, 0], ate: [2, 2] });
    expect(ruim.erro).toBe(true);
    const exato = await usar(token, 'definir_grid', { projeto: codigo, lado: 40, origem: [85, 3] });
    expect((await (await pagina(tokenDoLink(exato.texto), '')).json()) as object).toMatchObject({
      pedido: { tipo: 'exato', alinhamento: { pxPorQuadrado: 40, origemX: 5, origemY: 3 } },
    });
  });

  it('recusa grid absurdo, token vencido, jogador e projeto de outra pessoa', async () => {
    const token = await novoToken('mestre@dev.local');
    const { codigo, envio } = await criar(token);
    await mandar(envio, JPEG);
    const t = tokenDoLink((await usar(token, 'definir_grid', { projeto: codigo })).texto);
    const absurdo = await concluir(t, {
      tipo: 'pronto',
      larguraPx: 9000,
      alturaPx: 100,
      alinhamento: { pxPorQuadrado: 5, origemX: 0, origemY: 0 },
      origem: 'exato',
      confianca: null,
    });
    expect(absurdo.status).toBe(400);
    await env.DB.prepare('UPDATE preparos SET pagina_expira = 1 WHERE codigo = ?')
      .bind(codigo)
      .run();
    expect((await pagina(t, '')).status).toBe(401);

    const outro = await novoToken('dono@dev.local');
    expect((await usar(outro, 'definir_grid', { projeto: codigo })).erro).toBe(true);
    const jogador = await novoToken('jogador@dev.local');
    expect((await usar(jogador, 'criar_projeto', { nome: 'X' })).erro).toBe(true);
  });

  it('com várias campanhas, pergunta em qual criar', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO campanhas (id, nome, criado_em) VALUES ('c2', 'Torre', 1)",
      ),
      env.DB.prepare(
        "INSERT OR IGNORE INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES ('c2', 'u-dono', 'dono', 1)",
      ),
    ]);
    const token = await novoToken('dono@dev.local');
    const r = await usar(token, 'criar_projeto', { nome: 'Gruta' });
    expect(r.erro).toBe(true);
    expect(r.texto).toContain('Torre');
    const certo = await usar(token, 'criar_projeto', { nome: 'Gruta', campanha: 'torre' });
    expect(certo.texto).toContain('campanha “Torre”');
  });
});
