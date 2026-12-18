/** Mapas na nuvem (parte 1e): gravação com versão, arquivos no R2 e permissões. */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { criarMapa } from '../../src/motor/mapa';
import type { Mapa } from '../../src/motor/tipos';
import type { MapaCompleto, MapaResumo, PedidoGravarMapa } from '../../src/shared/mapas';
import { api, BASE, entrar, semear } from './ajuda';

beforeEach(semear);

const png = (n: number): Uint8Array =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n, n, n]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function enviar(cookie: string, m: string, tipo: string, bytes: Uint8Array, c = 'c1') {
  return SELF.fetch(`${BASE}/api/campanhas/${c}/mapas/${m}/arquivos/${tipo}`, {
    method: 'PUT',
    headers: { Cookie: cookie, Origin: BASE, 'Content-Type': 'application/octet-stream' },
    body: bytes,
  });
}

async function chave(cookie: string, m: string, tipo: string, bytes: Uint8Array): Promise<string> {
  const r = await enviar(cookie, m, tipo, bytes);
  expect(r.status).toBe(201);
  return ((await r.json()) as { chave: string }).chave;
}

function mapaDeTeste(id: string, comImagem = true): Mapa {
  const m = criarMapa(
    'Masmorra fictícia',
    comImagem
      ? {
          chave: 'local',
          larguraPx: 1000,
          alturaPx: 700,
          alinhamento: { pxPorQuadrado: 50, origemX: 0, origemY: 0 },
        }
      : null,
  );
  return { ...m, id };
}

function gravar(cookie: string, m: string, corpo: Partial<PedidoGravarMapa>, c = 'c1') {
  return api(`/api/campanhas/${c}/mapas/${m}`, { cookie, metodo: 'PUT', corpo });
}

describe('mapas na nuvem', () => {
  it('cria, lê e atualiza com controle de versão', async () => {
    const cookie = await entrar('mestre@dev.local');
    const id = 'mapa-a';
    const imagemKey = await chave(cookie, id, 'imagem', jpeg);
    const mapa = mapaDeTeste(id);
    const pedido: PedidoGravarMapa = {
      ordem: 0,
      mapa,
      imagemKey,
      nevoaKey: null,
      memoriaKey: null,
      versaoBase: 0,
    };
    const r1 = await gravar(cookie, id, pedido);
    expect(r1.status).toBe(201);
    expect(await r1.json()).toMatchObject({ versao: 1 });

    const lista = (await (await api('/api/campanhas/c1/mapas', { cookie })).json()) as MapaResumo[];
    expect(lista.map((m) => [m.id, m.nome, m.largura, m.altura])).toEqual([
      [id, 'Masmorra fictícia', 20, 14],
    ]);

    const nevoaKey = await chave(cookie, id, 'nevoa', png(1));
    const r2 = await gravar(cookie, id, { ...pedido, nevoaKey, versaoBase: 1 });
    expect(await r2.json()).toMatchObject({ versao: 2 });

    const lido = (await (
      await api(`/api/campanhas/c1/mapas/${id}`, { cookie })
    ).json()) as MapaCompleto;
    expect(lido).toMatchObject({ versao: 2, imagemKey, nevoaKey, memoriaKey: null });
    expect(lido.mapa.id).toBe(id);

    // Gravar de novo a partir da versão 1: outro aparelho já gravou a 2.
    const conflito = await gravar(cookie, id, { ...pedido, versaoBase: 1 });
    expect(conflito.status).toBe(409);
    expect(await conflito.json()).toMatchObject({ versaoAtual: 2 });

    const arquivo = await api(`/api/campanhas/c1/mapas/${id}/arquivos/nevoa`, { cookie });
    expect(arquivo.status).toBe(200);
    expect(new Uint8Array(await arquivo.arrayBuffer())).toEqual(png(1));
  });

  it('mapa criado do zero não precisa de imagem; com piso, precisa', async () => {
    const cookie = await entrar('mestre@dev.local');
    const sem = await gravar(cookie, 'mapa-b', {
      ordem: 0,
      mapa: mapaDeTeste('mapa-b', false),
      imagemKey: null,
      nevoaKey: null,
      memoriaKey: null,
      versaoBase: 0,
    });
    expect(sem.status).toBe(201);
    const com = await gravar(cookie, 'mapa-c', {
      ordem: 0,
      mapa: mapaDeTeste('mapa-c'),
      imagemKey: null,
      nevoaKey: null,
      memoriaKey: null,
      versaoBase: 0,
    });
    expect(com.status).toBe(400);
  });

  it('recusa mapa com id diferente do endereço ou formato desconhecido', async () => {
    const cookie = await entrar('mestre@dev.local');
    const base = { ordem: 0, imagemKey: null, nevoaKey: null, memoriaKey: null, versaoBase: 0 };
    const outro = await gravar(cookie, 'mapa-d', { ...base, mapa: mapaDeTeste('mapa-x', false) });
    expect(outro.status).toBe(400);
    const velho = await gravar(cookie, 'mapa-d', {
      ...base,
      mapa: { ...mapaDeTeste('mapa-d', false), formato: 99 } as unknown as Mapa,
    });
    expect(velho.status).toBe(400);
  });

  it('névoa e memória só aceitam PNG; a imagem aceita JPEG, PNG e WebP', async () => {
    const cookie = await entrar('mestre@dev.local');
    expect((await enviar(cookie, 'mapa-e', 'nevoa', jpeg)).status).toBe(415);
    expect((await enviar(cookie, 'mapa-e', 'imagem', new Uint8Array([1, 2, 3]))).status).toBe(415);
    expect((await enviar(cookie, 'mapa-e', 'outra', png(2))).status).toBe(404);
  });

  it('jogador não lê nem grava mapas; quem não é membro nem sabe que a campanha existe', async () => {
    const jogador = await entrar('jogador@dev.local');
    expect((await api('/api/campanhas/c1/mapas', { cookie: jogador })).status).toBe(403);
    const fora = await entrar('fora@dev.local');
    expect((await api('/api/campanhas/c1/mapas', { cookie: fora })).status).toBe(404);
    expect((await api('/api/campanhas/c1/mapas')).status).toBe(401);
  });

  it('apagar remove o mapa e os arquivos do R2', async () => {
    const cookie = await entrar('dono@dev.local');
    const id = 'mapa-f';
    const imagemKey = await chave(cookie, id, 'imagem', png(3));
    await gravar(cookie, id, {
      ordem: 0,
      mapa: mapaDeTeste(id),
      imagemKey,
      nevoaKey: null,
      memoriaKey: null,
      versaoBase: 0,
    });
    const r = await api(`/api/campanhas/c1/mapas/${id}`, { cookie, metodo: 'DELETE' });
    expect(r.status).toBe(204);
    expect(await env.ARQUIVOS.head(imagemKey)).toBeNull();
    expect((await api(`/api/campanhas/c1/mapas/${id}`, { cookie })).status).toBe(404);
  });
});
