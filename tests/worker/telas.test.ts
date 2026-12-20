import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { tokenAleatorio } from '../../src/worker/cripto';
import { api, BASE, entrar, semear } from './ajuda';

beforeEach(semear);

async function campanha(id: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO campanhas (id, nome, criado_em) VALUES (?, ?, 0)').bind(
      id,
      `Campanha ${id}`,
    ),
    env.DB.prepare(
      `INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES
        (?, 'u-dono', 'dono', 0), (?, 'u-mestre', 'mestre', 0), (?, 'u-jogador', 'jogador', 0)`,
    ).bind(id, id, id),
  ]);
}

const pedirCodigo = (token: string) =>
  SELF.fetch(`${BASE}/api/telas/pareamentos`, {
    method: 'POST',
    headers: { Origin: BASE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });

const estado = (token: string) =>
  SELF.fetch(`${BASE}/api/telas/eu`, { headers: { Authorization: `Bearer ${token}` } });

async function parear(campanhaId: string): Promise<{ token: string; telaId: string }> {
  const token = tokenAleatorio();
  const { codigo } = (await (await pedirCodigo(token)).json()) as { codigo: string };
  const r = await api(`/api/campanhas/${campanhaId}/telas`, {
    cookie: await entrar('mestre@dev.local'),
    metodo: 'POST',
    corpo: { codigo, nome: 'Notebook' },
  });
  expect(r.status).toBe(201);
  const { id } = (await r.json()) as { id: string };
  return { token, telaId: id };
}

interface Conexao {
  ws: WebSocket;
  mensagens: (string | ArrayBuffer)[];
  fechou: Promise<number>;
  resposta: Response;
}

function aceitar(resposta: Response): Conexao {
  const ws = resposta.webSocket!;
  const mensagens: (string | ArrayBuffer)[] = [];
  ws.addEventListener('message', (e) => mensagens.push(e.data as string | ArrayBuffer));
  const fechou = new Promise<number>((ok) => ws.addEventListener('close', (e) => ok(e.code)));
  ws.accept();
  return { ws, mensagens, fechou, resposta };
}

async function abrirTela(token: string): Promise<Conexao> {
  const resposta = await SELF.fetch(`${BASE}/api/telas/ao-vivo`, {
    headers: { Upgrade: 'websocket', Origin: BASE, 'Sec-WebSocket-Protocol': `fog3d, ${token}` },
  });
  expect(resposta.status).toBe(101);
  return aceitar(resposta);
}

async function mestreAoVivo(campanhaId: string): Promise<Conexao> {
  const resposta = await SELF.fetch(`${BASE}/api/campanhas/${campanhaId}/ao-vivo`, {
    headers: { Upgrade: 'websocket', Origin: BASE, Cookie: await entrar('mestre@dev.local') },
  });
  expect(resposta.status).toBe(101);
  return aceitar(resposta);
}

const esperarAte = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
};

describe('notebooks de jogador', () => {
  it('o notebook pede um código e espera; o mestre confirma e o notebook passa a valer', async () => {
    await campanha('t1');
    const token = tokenAleatorio();
    const r = await pedirCodigo(token);
    expect(r.status).toBe(201);
    const { codigo } = (await r.json()) as { codigo: string };
    expect(codigo).toMatch(/^\d{6}$/);
    expect((await estado(token)).status).toBe(202);

    const mestre = await entrar('mestre@dev.local');
    const c = await api('/api/campanhas/t1/telas', {
      cookie: mestre,
      metodo: 'POST',
      corpo: { codigo, nome: 'Notebook da Ana' },
    });
    expect(c.status).toBe(201);
    const e = await estado(token);
    expect(e.status).toBe(200);
    expect(await e.json()).toMatchObject({
      campanha: { id: 't1', nome: 'Campanha t1' },
      tela: { nome: 'Notebook da Ana' },
    });
    const lista = (await (await api('/api/campanhas/t1/telas', { cookie: mestre })).json()) as {
      telas: { nome: string }[];
    };
    expect(lista.telas.map((t) => t.nome)).toEqual(['Notebook da Ana']);

    // O código some depois de usado; o banco nunca guardou o token.
    const deNovo = await api('/api/campanhas/t1/telas', {
      cookie: mestre,
      metodo: 'POST',
      corpo: { codigo, nome: 'X' },
    });
    expect(deNovo.status).toBe(404);
    const vazamento = await env.DB.prepare('SELECT count(*) AS n FROM telas WHERE token_hash = ?')
      .bind(token)
      .first<{ n: number }>();
    expect(vazamento!.n).toBe(0);
  });

  it('token desconhecido ou malformado não vale; código expirado não serve', async () => {
    expect((await estado(tokenAleatorio())).status).toBe(401);
    expect((await estado('curto')).status).toBe(401);
    expect((await pedirCodigo('curto')).status).toBe(400);
    await campanha('t2');
    const token = tokenAleatorio();
    const { codigo } = (await (await pedirCodigo(token)).json()) as { codigo: string };
    await env.DB.prepare('UPDATE pareamentos SET expira_em = 0 WHERE codigo = ?')
      .bind(codigo)
      .run();
    const r = await api('/api/campanhas/t2/telas', {
      cookie: await entrar('mestre@dev.local'),
      metodo: 'POST',
      corpo: { codigo, nome: 'Notebook' },
    });
    expect(r.status).toBe(404);
  });

  it('jogador não pareia nem lista notebooks', async () => {
    await campanha('t3');
    const jogador = await entrar('jogador@dev.local');
    expect((await api('/api/campanhas/t3/telas', { cookie: jogador })).status).toBe(403);
    const r = await api('/api/campanhas/t3/telas', {
      cookie: jogador,
      metodo: 'POST',
      corpo: { codigo: '123456', nome: 'x' },
    });
    expect(r.status).toBe(403);
  });

  it('a sala repassa ao notebook o que o mestre manda, texto e binário, e pede tudo quando ele entra', async () => {
    await campanha('t4');
    const { token } = await parear('t4');
    const mestre = await mestreAoVivo('t4');
    await esperarAte(() => mestre.mensagens.length > 0);
    expect(JSON.parse(String(mestre.mensagens[0]))).toMatchObject({ telas: 0, mestres: 1 });

    const tela = await abrirTela(token);
    expect(tela.resposta.headers.get('Sec-WebSocket-Protocol')).toBe('fog3d');
    await esperarAte(() => mestre.mensagens.some((m) => String(m).includes('"pedirTudo":true')));
    expect(
      mestre.mensagens.map((m) => JSON.parse(String(m)) as { telas: number; pedirTudo: boolean }),
    ).toContainEqual({ tipo: 'presenca', telas: 1, mestres: 1, pedirTudo: true });

    mestre.ws.send(JSON.stringify({ tipo: 'fim', versao: 1 }));
    mestre.ws.send(new Uint8Array([70, 79, 71, 52, 0, 0, 0, 0]).buffer);
    await esperarAte(() => tela.mensagens.length >= 2);
    expect(tela.mensagens[0]).toBe('{"tipo":"fim","versao":1}');
    // No teste, o binário chega como Blob (no navegador, `binaryType = 'arraybuffer'`).
    const bin = tela.mensagens[1] as unknown as Blob;
    expect(new Uint8Array(await bin.arrayBuffer())[0]).toBe(70);

    // O notebook só recebe: o que ele manda não chega ao mestre nem a outros.
    const antes = mestre.mensagens.length;
    tela.ws.send('{"tipo":"fim","versao":1}');
    await new Promise((r) => setTimeout(r, 50));
    expect(mestre.mensagens.length).toBe(antes);
  });

  it('desconectar o notebook derruba a conexão na hora e o token deixa de valer', async () => {
    await campanha('t5');
    const { token, telaId } = await parear('t5');
    const tela = await abrirTela(token);
    const r = await api(`/api/campanhas/t5/telas/${telaId}`, {
      cookie: await entrar('mestre@dev.local'),
      metodo: 'DELETE',
    });
    expect(r.status).toBe(204);
    expect(await tela.fechou).toBe(4003);
    expect((await estado(token)).status).toBe(401);
    const de = await SELF.fetch(`${BASE}/api/telas/ao-vivo`, {
      headers: { Upgrade: 'websocket', Origin: BASE, 'Sec-WebSocket-Protocol': `fog3d, ${token}` },
    });
    expect(de.status).toBe(401);
  });

  it('o mestre só entra da própria origem e sendo mestre ou dono', async () => {
    await campanha('t6');
    const outra = await SELF.fetch(`${BASE}/api/campanhas/t6/ao-vivo`, {
      headers: {
        Upgrade: 'websocket',
        Origin: 'https://malicioso.example',
        Cookie: await entrar('mestre@dev.local'),
      },
    });
    expect(outra.status).toBe(403);
    const jogador = await SELF.fetch(`${BASE}/api/campanhas/t6/ao-vivo`, {
      headers: { Upgrade: 'websocket', Origin: BASE, Cookie: await entrar('jogador@dev.local') },
    });
    expect(jogador.status).toBe(403);
  });
});
